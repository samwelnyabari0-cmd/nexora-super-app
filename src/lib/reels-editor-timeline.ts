import { getReelsFinalFrameTime } from "@/lib/reels-editor-media";

export type ReelsTimelineClip = {
  id: string;
  name: string;
  file: File;
  start: number;
  end: number;
  duration: number;
};

const waitFor = (video: HTMLVideoElement, event: "loadedmetadata" | "seeked" | "ended") =>
  new Promise<void>((resolve, reject) => {
    const done = () => { cleanup(); resolve(); };
    const failed = () => { cleanup(); reject(new Error("A selected clip could not be decoded.")); };
    const cleanup = () => {
      video.removeEventListener(event, done);
      video.removeEventListener("error", failed);
    };
    video.addEventListener(event, done, { once: true });
    video.addEventListener("error", failed, { once: true });
  });

const waitForSeek = async (video: HTMLVideoElement, time: number) => {
  if (Math.abs(video.currentTime - time) < 0.005 && !video.seeking) return;
  const pending = waitFor(video, "seeked");
  video.currentTime = time;
  await pending;
};

export async function readClipDuration(file: File): Promise<number> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.preload = "metadata";
  video.muted = true;
  try {
    const loaded = waitFor(video, "loadedmetadata");
    video.src = url;
    await loaded;
    if (!Number.isFinite(video.duration) || video.duration <= 0) {
      throw new Error(file.name + " has no readable duration.");
    }
    return video.duration;
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

/**
 * Renders an ordered set of source ranges into one browser-recorded video.
 * The output becomes the editor's source, so existing crop/effect/caption/audio
 * controls and the normal export path operate on the combined timeline.
 */
export async function renderReelsTimeline(
  clips: ReelsTimelineClip[],
  onProgress?: (percent: number) => void,
): Promise<File> {
  if (!clips.length) throw new Error("Add at least one video clip to the timeline.");
  if (typeof MediaRecorder === "undefined") {
    throw new Error("This browser cannot render a multi-clip timeline. Use a current Chrome or Safari browser.");
  }
  const mimeType = ["video/mp4;codecs=avc1.42E01E", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"]
    .find((type) => MediaRecorder.isTypeSupported(type));
  if (!mimeType) throw new Error("No supported video encoder is available for timeline rendering.");

  const video = document.createElement("video");
  video.playsInline = true;
  video.preload = "auto";
  video.crossOrigin = "anonymous";
  video.volume = 1;
  video.muted = false;
  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const canvas = document.createElement("canvas");
  canvas.width = mobile ? 480 : 720;
  canvas.height = mobile ? 854 : 1280;
  const frameRate = mobile ? 20 : 24;
  const context2d = canvas.getContext("2d");
  if (!context2d || typeof canvas.captureStream !== "function") {
    throw new Error("This browser cannot compose video frames for a multi-clip timeline.");
  }

  const AudioContextClass = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  const audioContext = AudioContextClass ? new AudioContextClass() : null;
  const audioDestination = audioContext?.createMediaStreamDestination();
  let audioSource: MediaElementAudioSourceNode | null = null;
  if (audioContext && audioDestination) {
    await audioContext.resume();
    audioSource = audioContext.createMediaElementSource(video);
    audioSource.connect(audioDestination);
  }

  const canvasStream = canvas.captureStream(frameRate);
  const outputStream = new MediaStream([
    ...canvasStream.getVideoTracks(),
    ...(audioDestination?.stream.getAudioTracks() ?? []),
  ]);
  const recorder = new MediaRecorder(outputStream, { mimeType, videoBitsPerSecond: mobile ? 1_800_000 : 3_000_000, audioBitsPerSecond: 128_000 });
  const chunks: Blob[] = [];
  const totalDuration = clips.reduce((sum, clip) => sum + Math.max(0, clip.end - clip.start), 0);
  if (totalDuration < 0.2) throw new Error("The timeline must contain at least 0.2 seconds of video.");
  let completedDuration = 0;
  let animation = 0;
  let currentUrl: string | null = null;
  let stopped = false;
  const drawCurrentFrame = () => {
    if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth && video.videoHeight) {
      const scale = Math.min(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
      const drawWidth = video.videoWidth * scale;
      const drawHeight = video.videoHeight * scale;
      const drawX = (canvas.width - drawWidth) / 2;
      const drawY = (canvas.height - drawHeight) / 2;
      context2d.fillStyle = "#000";
      context2d.fillRect(0, 0, canvas.width, canvas.height);
      context2d.drawImage(video, 0, 0, video.videoWidth, video.videoHeight, drawX, drawY, drawWidth, drawHeight);
    }
  };
  const draw = () => {
    drawCurrentFrame();
    if (!stopped) animation = requestAnimationFrame(draw);
  };
  const recordingDone = new Promise<Blob>((resolve, reject) => {
    recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
    recorder.onerror = () => reject(new Error("The browser stopped while rendering the multi-clip timeline."));
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: mimeType });
      if (!blob.size) reject(new Error("The timeline renderer produced an empty video."));
      else resolve(blob);
    };
  });

  try {
    currentUrl = URL.createObjectURL(clips[0].file);
    const firstLoaded = waitFor(video, "loadedmetadata");
    video.src = currentUrl;
    video.load();
    await firstLoaded;
    await waitForSeek(video, Math.max(0, Math.min(clips[0].start, video.duration)));
    recorder.start(500);
    animation = requestAnimationFrame(draw);
    for (let index = 0; index < clips.length; index += 1) {
      const clip = clips[index];
      if (index > 0) {
        if (currentUrl) URL.revokeObjectURL(currentUrl);
        currentUrl = URL.createObjectURL(clip.file);
        video.pause();
        const loaded = waitFor(video, "loadedmetadata");
        video.src = currentUrl;
        video.load();
        await loaded;
        await waitForSeek(video, Math.max(0, Math.min(clip.start, video.duration)));
      }
      const clipStart = Math.max(0, Math.min(clip.start, video.duration));
      const clipEnd = Math.max(clipStart + 0.05, Math.min(clip.end, video.duration));
      const remaining = new Promise<void>((resolve, reject) => {
        let finishingClip = false;
        const cleanup = () => {
          video.removeEventListener("ended", finishClip);
          video.removeEventListener("error", failed);
          video.removeEventListener("timeupdate", checkEnd);
        };
        const finishClip = () => {
          if (finishingClip) return;
          finishingClip = true;
          video.pause();
          cleanup();
          const finalFrameTime = getReelsFinalFrameTime(clipStart, clipEnd, frameRate);
          void waitForSeek(video, finalFrameTime).then(() => {
            drawCurrentFrame();
            resolve();
          }).catch(() => reject(new Error("Could not finalize the last frame of " + clip.name)));
        };
        const failed = () => { cleanup(); reject(new Error("Playback failed while rendering " + clip.name)); };
        const checkEnd = () => {
          if (video.currentTime >= clipEnd - 1 / frameRate) finishClip();
        };
        video.addEventListener("ended", finishClip);
        video.addEventListener("error", failed, { once: true });
        video.addEventListener("timeupdate", checkEnd);
      });
      await video.play();
      await remaining;
      completedDuration += clipEnd - clipStart;
      onProgress?.(Math.min(100, Math.round((completedDuration / totalDuration) * 100)));
    }
    stopped = true;
    cancelAnimationFrame(animation);
    video.pause();
    drawCurrentFrame();
    recorder.stop();
    const blob = await recordingDone;
    const extension = mimeType.includes("mp4") ? "mp4" : "webm";
    return new File([blob], "nexora-multiclip-timeline." + extension, { type: mimeType });
  } catch (error) {
    stopped = true;
    cancelAnimationFrame(animation);
    if (recorder.state === "recording") recorder.stop();
    throw error;
  } finally {
    if (currentUrl) URL.revokeObjectURL(currentUrl);
    video.pause();
    video.removeAttribute("src");
    video.load();
    outputStream.getTracks().forEach((track) => track.stop());
    if (audioSource) audioSource.disconnect();
    await audioContext?.close().catch(() => undefined);
  }
}