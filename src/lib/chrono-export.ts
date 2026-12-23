import type { ChronoClip, ChronoProject } from "./chrono-project";
import {
  getChronoAudioGain,
  getChronoClipRenderState,
  getChronoChromaKeyAlpha,
  getChronoAudioEqValues,
  getChronoClipFilter,
} from "./chrono-render";

export type ChronoExportResult = {
  blob: Blob;
  mimeType: string;
  extension: "jpg" | "png" | "webm";
};

export function supportedChronoVideoType(): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  return (
    ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find((type) =>
      MediaRecorder.isTypeSupported(type),
    ) ?? null
  );
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("The selected image could not be loaded for export."));
    image.src = src;
  });
}

function drawChronoMediaFrame(
  context: CanvasRenderingContext2D,
  source: CanvasImageSource,
  x: number,
  y: number,
  width: number,
  height: number,
  clip: ChronoClip,
) {
  context.save();
  const mask = clip.mask;
  if (mask && mask.shape !== "rectangle") {
    context.beginPath();
    if (mask.inverted) context.rect(x, y, width, height);
    if (mask.shape === "circle") {
      context.ellipse(x + width / 2, y + height / 2, width / 2, height / 2, 0, 0, Math.PI * 2);
    } else if (mask.shape === "rounded") {
      context.roundRect(x, y, width, height, Math.min(width, height) * 0.12);
    } else {
      const points: Record<string, Array<[number, number]>> = {
        diamond: [[.5,0],[1,.5],[.5,1],[0,.5]],
        triangle: [[.5,0],[1,1],[0,1]],
        hexagon: [[.25,0],[.75,0],[1,.5],[.75,1],[.25,1],[0,.5]],
        pentagon: [[.5,0],[1,.38],[.8,1],[.2,1],[0,.38]],
        star: [[.5,0],[.61,.35],[1,.35],[.68,.57],[.79,1],[.5,.73],[.21,1],[.32,.57],[0,.35],[.39,.35]],
        heart: [[.5,.96],[.08,.55],[.02,.38],[.06,.18],[.22,.08],[.38,.14],[.5,.31],[.62,.14],[.78,.08],[.94,.18],[.98,.38],[.92,.55]],
      };
      const vertices = points[mask.shape] ?? [[0,0],[1,0],[1,1],[0,1]];
      context.moveTo(x + vertices[0][0] * width, y + vertices[0][1] * height);
      vertices.slice(1).forEach(([px, py]) => context.lineTo(x + px * width, y + py * height));
      context.closePath();
    }
    context.clip(mask.inverted ? "evenodd" : "nonzero");
  }
  if (clip.chromaKey?.enabled) {
    const temp = document.createElement("canvas");
    const tempWidth = Math.max(1, Math.min(1280, Math.round(Math.abs(width))));
    const tempHeight = Math.max(1, Math.round(tempWidth * Math.abs(height / width)));
    temp.width = tempWidth;
    temp.height = tempHeight;
    const tempContext = temp.getContext("2d", { willReadFrequently: true });
    if (!tempContext) throw new Error("Green-screen processing is not supported in this browser.");
    tempContext.drawImage(source, 0, 0, tempWidth, tempHeight);
    let pixels: ImageData;
    try {
      pixels = tempContext.getImageData(0, 0, tempWidth, tempHeight);
    } catch {
      throw new Error(
        "Green-screen removal requires media with canvas-safe access. Import the file into your NEXORA Vault and retry.",
      );
    }
    const key = clip.chromaKey;
    for (let index = 0; index < pixels.data.length; index += 4) {
      pixels.data[index + 3] = Math.round(
        pixels.data[index + 3] *
          getChronoChromaKeyAlpha(
            pixels.data[index],
            pixels.data[index + 1],
            pixels.data[index + 2],
            key.color,
            key.tolerance,
            key.softness,
          ),
      );
    }
    tempContext.putImageData(pixels, 0, 0);
    context.drawImage(temp, x, y, width, height);
  } else {
    context.drawImage(source, x, y, width, height);
  }
  context.restore();
}

export async function exportChronoImage(
  clip: ChronoClip,
  options: { width: number; height: number; format: "image/jpeg" | "image/png"; quality: number },
): Promise<ChronoExportResult> {
  if (clip.type !== "image") throw new Error("Select a photo clip to export an image.");
  const image = await loadImage(clip.src);
  const canvas = document.createElement("canvas");
  canvas.width = options.width;
  canvas.height = options.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas export is not supported in this browser.");
  context.filter = getChronoClipFilter(clip);
  if (clip.effects?.includes("glow")) {
    context.shadowColor = "rgba(34,211,238,.8)";
    context.shadowBlur = 24;
  }
  const scale = Math.max(canvas.width / image.naturalWidth, canvas.height / image.naturalHeight);
  const width = image.naturalWidth * scale;
  const height = image.naturalHeight * scale;
  drawChronoMediaFrame(
    context,
    image,
    (canvas.width - width) / 2,
    (canvas.height - height) / 2,
    width,
    height,
    clip,
  );
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) =>
        result ? resolve(result) : reject(new Error("The browser could not encode this image.")),
      options.format,
      options.quality,
    );
  });
  return {
    blob,
    mimeType: options.format,
    extension: options.format === "image/png" ? "png" : "jpg",
  };
}

export async function exportChronoVideo(
  project: ChronoProject,
  clip: ChronoClip,
): Promise<ChronoExportResult> {
  const mimeType = supportedChronoVideoType();
  if (!mimeType) throw new Error("This browser does not support WebM video export.");
  if (clip.type !== "video") throw new Error("Select a video clip to export a video.");
  const video = document.createElement("video");
  video.src = clip.src;
  video.muted = true;
  video.playsInline = true;
  video.crossOrigin = "anonymous";
  await new Promise<void>((resolve, reject) => {
    video.onloadedmetadata = () => resolve();
    video.onerror = () => reject(new Error("The selected video could not be loaded for export."));
  });
  const canvas = document.createElement("canvas");
  canvas.width = project.width;
  canvas.height = project.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas video export is not supported.");
  const stream = canvas.captureStream(project.frameRate);
  const recorder = new MediaRecorder(stream, { mimeType });
  const chunks: Blob[] = [];
  const done = new Promise<Blob>((resolve, reject) => {
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    recorder.onerror = () => reject(new Error("Video export failed while recording."));
    recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
  });
  const duration = Math.max(0.25, Math.min(clip.duration, clip.trim.end - clip.trim.start));
  if (Math.abs(video.currentTime - clip.trim.start) > 0.01) {
    video.currentTime = clip.trim.start;
    await new Promise<void>((resolve) => {
      video.onseeked = () => resolve();
    });
  }
  if (video.readyState < 2) {
    await new Promise<void>((resolve) => {
      video.oncanplay = () => resolve();
    });
  }
  recorder.start(250);
  await video.play();
  const started = performance.now();
  await new Promise<void>((resolve) => {
    const draw = () => {
      context.clearRect(0, 0, canvas.width, canvas.height);
      const scale = Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
      const width = video.videoWidth * scale;
      const height = video.videoHeight * scale;
      context.drawImage(
        video,
        (canvas.width - width) / 2,
        (canvas.height - height) / 2,
        width,
        height,
      );
      if (performance.now() - started >= duration * 1000 || video.ended) {
        video.pause();
        resolve();
      } else requestAnimationFrame(draw);
    };
    requestAnimationFrame(draw);
  });
  recorder.stop();
  stream.getTracks().forEach((track) => track.stop());
  const blob = await done;
  return { blob, mimeType, extension: "webm" };
}

export async function saveChronoExportToDevice(
  result: ChronoExportResult,
  filename: string,
): Promise<"saved" | "downloaded"> {
  const safeName =
    filename.replace(/[^a-z0-9-_]+/gi, "-").replace(/^-+|-+$/g, "") || "nexora-chrono-export";
  const file = new File([result.blob], safeName + "." + result.extension, {
    type: result.mimeType,
  });
  const picker = (
    window as Window & {
      showSaveFilePicker?: (options: {
        suggestedName: string;
        types: Array<{ description: string; accept: Record<string, string[]> }>;
      }) => Promise<{
        createWritable: () => Promise<{
          write: (file: File) => Promise<void>;
          close: () => Promise<void>;
        }>;
      }>;
    }
  ).showSaveFilePicker;
  if (picker) {
    const handle = await picker({
      suggestedName: file.name,
      types: [
        { description: "Chrono export", accept: { [result.mimeType]: ["." + result.extension] } },
      ],
    });
    const writable = await handle.createWritable();
    await writable.write(file);
    await writable.close();
    return "saved";
  }
  const url = URL.createObjectURL(result.blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = file.name;
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    return "downloaded";
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}

export async function exportChronoTimeline(
  project: ChronoProject,
  options: { quality?: "standard" | "high" | "maximum" } = {},
): Promise<ChronoExportResult> {
  const mimeType = supportedChronoVideoType();
  if (!mimeType) throw new Error("This browser does not support WebM video export.");
  const clips = project.tracks.flatMap((track) => track.clips.map((clip) => ({ track, clip })));
  if (!clips.length) throw new Error("Add media to the timeline before exporting.");
  const duration = Math.max(
    project.duration,
    ...clips.map(({ clip }) => clip.start + clip.duration),
  );
  const canvas = document.createElement("canvas");
  canvas.width = project.width;
  canvas.height = project.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas video export is not supported.");
  const canvasStream = canvas.captureStream(project.frameRate);
  const AudioContextConstructor = window.AudioContext;
  const audioContext = AudioContextConstructor ? new AudioContextConstructor() : null;
  const audioResume = audioContext?.resume();
  const audioDestination = audioContext?.createMediaStreamDestination();
  const media = new Map<string, HTMLMediaElement>();
  const gains = new Map<
    string,
    { gain: GainNode; low: BiquadFilterNode; mid: BiquadFilterNode; high: BiquadFilterNode }
  >();
  const images = new Map<string, HTMLImageElement>();

  try {
    const loadTasks = clips.map(async ({ clip, track }) => {
      if (clip.type === "image" || clip.type === "overlay") {
        if (!clip.src) return;
        images.set(clip.id, await loadImage(clip.src));
        return;
      }
      if (clip.type !== "video" && clip.type !== "audio") return;
      const element = document.createElement(clip.type === "video" ? "video" : "audio");
      element.src = clip.src;
      element.preload = "auto";
      element.crossOrigin = "anonymous";
      if (element instanceof HTMLVideoElement) element.playsInline = true;
      element.muted = false;
      element.playbackRate = clip.speed ?? 1;
      element.load();
      media.set(clip.id, element);
      await new Promise<void>((resolve, reject) => {
        if (element.readyState >= 2) resolve();
        else {
          element.oncanplay = () => resolve();
          element.onerror = () =>
            reject(new Error("A timeline media item could not be loaded for export."));
        }
      });
      if (audioContext && audioDestination) {
        const source = audioContext.createMediaElementSource(element);
        const low = audioContext.createBiquadFilter();
        low.type = "lowshelf";
        low.frequency.value = 180;
        const mid = audioContext.createBiquadFilter();
        mid.type = "peaking";
        mid.frequency.value = 1000;
        mid.Q.value = 0.8;
        const high = audioContext.createBiquadFilter();
        high.type = "highshelf";
        high.frequency.value = 5000;
        const eq = getChronoAudioEqValues(clip.audioEq);
        low.gain.value = eq.low;
        mid.gain.value = eq.mid;
        high.gain.value = eq.high;
        const gain = audioContext.createGain();
        gain.gain.value = track.muted ? 0 : (clip.volume ?? 1);
        source.connect(low);
        low.connect(mid);
        mid.connect(high);
        high.connect(gain);
        gain.connect(audioDestination);
        gains.set(clip.id, { gain, low, mid, high });
      } else if (track.muted) {
        element.muted = true;
      }
    });
    await Promise.all(loadTasks);
    if (audioResume) await audioResume;

    const streamTracks = [
      ...canvasStream.getVideoTracks(),
      ...(audioDestination?.stream.getAudioTracks() ?? []),
    ];
    const bitrates = {
      standard: 4_000_000,
      high: 8_000_000,
      maximum: project.width >= 3000 || project.height >= 3000 ? 24_000_000 : 16_000_000,
    };
    const recorder = new MediaRecorder(new MediaStream(streamTracks), {
      mimeType,
      videoBitsPerSecond: bitrates[options.quality ?? "high"],
      audioBitsPerSecond: 192_000,
    });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };

    const ordered = [...clips].sort((a, b) => a.track.order - b.track.order);
    const started = performance.now();
    recorder.start(250);

    const blob = await new Promise<Blob>((resolve, reject) => {
      let raf = 0;
      const render = () => {
        const elapsed = (performance.now() - started) / 1000;
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.fillStyle = "#05070d";
        context.fillRect(0, 0, canvas.width, canvas.height);

        for (const { track, clip } of ordered) {
          const localTime = elapsed - clip.start;
          const active = localTime >= 0 && localTime < clip.duration;
          const element = media.get(clip.id);
          if (element) {
            if (active) {
              const targetTime = clip.trim.start + localTime * (clip.speed ?? 1);
              const maxMediaTime = Math.max(clip.trim.start, clip.trim.end);
              if (Math.abs(element.currentTime - Math.min(targetTime, maxMediaTime)) > 0.4) {
                try {
                  element.currentTime = Math.min(targetTime, maxMediaTime);
                } catch {
                  /* Media may still be seeking. */
                }
              }
              if (element.paused && targetTime < maxMediaTime) {
                void element.play().catch(() => undefined);
              }
              if (element instanceof HTMLVideoElement && element.readyState >= 2) {
                const renderState = getChronoClipRenderState(clip, localTime);
                const scale = Math.max(
                  canvas.width / element.videoWidth,
                  canvas.height / element.videoHeight,
                );
                const width = element.videoWidth * scale;
                const height = element.videoHeight * scale;
                context.save();
                context.globalAlpha = renderState.opacity;
                context.filter = renderState.filter;
                context.translate(
                  canvas.width / 2 + (renderState.x / 100) * canvas.width,
                  canvas.height / 2 + (renderState.y / 100) * canvas.height,
                );
                context.rotate((renderState.rotation * Math.PI) / 180);
                context.scale(renderState.scale, renderState.scale);
                if (clip.effects?.includes("glow")) {
                  context.shadowColor = "rgba(34,211,238,.8)";
                  context.shadowBlur = 24;
                }
                drawChronoMediaFrame(
                  context,
                  element,
                  -width / 2,
                  -height / 2,
                  width,
                  height,
                  clip,
                );
                context.restore();
              }
              const gain = gains.get(clip.id);
              if (gain) gain.gain.gain.value = getChronoAudioGain(clip, localTime, track.muted);
              else element.volume = getChronoAudioGain(clip, localTime, track.muted);
            } else if (!element.paused) {
              element.pause();
            }
          }

          if (!active || track.muted) continue;
          if (clip.type === "image" || (clip.type === "overlay" && clip.src)) {
            const image = images.get(clip.id);
            if (!image) continue;
            const renderState = getChronoClipRenderState(clip, localTime);
            const scale = Math.max(
              canvas.width / image.naturalWidth,
              canvas.height / image.naturalHeight,
            );
            const width = image.naturalWidth * scale;
            const height = image.naturalHeight * scale;
            context.save();
            context.globalAlpha = renderState.opacity;
            context.filter = renderState.filter;
            context.translate(
              canvas.width / 2 + (renderState.x / 100) * canvas.width,
              canvas.height / 2 + (renderState.y / 100) * canvas.height,
            );
            context.rotate((renderState.rotation * Math.PI) / 180);
            context.scale(renderState.scale, renderState.scale);
            if (clip.effects?.includes("glow")) {
              context.shadowColor = "rgba(34,211,238,.8)";
              context.shadowBlur = 24;
            }
            drawChronoMediaFrame(context, image, -width / 2, -height / 2, width, height, clip);
            context.restore();
          } else if (clip.type === "overlay" && clip.shape) {
            const renderState = getChronoClipRenderState(clip, localTime);
            const size = Math.min(canvas.width, canvas.height) * 0.24;
            context.save();
            context.globalAlpha = renderState.opacity;
            context.fillStyle = clip.color ?? "#22d3ee";
            context.translate(
              canvas.width / 2 + (renderState.x / 100) * canvas.width,
              canvas.height / 2 + (renderState.y / 100) * canvas.height,
            );
            context.rotate((renderState.rotation * Math.PI) / 180);
            context.scale(renderState.scale, renderState.scale);
            if (clip.shape === "circle") {
              context.beginPath();
              context.arc(0, 0, size / 2, 0, Math.PI * 2);
              context.fill();
            } else if (clip.shape === "star") {
              context.beginPath();
              for (let point = 0; point < 10; point += 1) {
                const radius = point % 2 === 0 ? size / 2 : size / 4;
                const angle = (Math.PI / 5) * point - Math.PI / 2;
                const x = Math.cos(angle) * radius;
                const y = Math.sin(angle) * radius;
                if (point === 0) context.moveTo(x, y);
                else context.lineTo(x, y);
              }
              context.closePath();
              context.fill();
            } else {
              context.fillRect(-size / 2, -size / 2, size, size);
            }
            context.restore();
          } else if (clip.type === "text" && clip.text) {
            const renderState = getChronoClipRenderState(clip, localTime);
            const style = clip.textStyle;
            const fontSize = Math.round((style?.fontSize ?? 28) * (canvas.height / 420));
            const maxWidth = canvas.width * 0.86;
            const lines = clip.text.split(/\r?\n/).slice(0, 8);
            const lineHeight = fontSize * 1.2;
            const paddingX = fontSize * 0.45;
            const paddingY = fontSize * 0.25;
            context.save();
            context.globalAlpha = renderState.opacity;
            context.translate(
              canvas.width / 2 + (renderState.x / 100) * canvas.width,
              canvas.height / 2 + (renderState.y / 100) * canvas.height,
            );
            context.rotate((renderState.rotation * Math.PI) / 180);
            context.scale(renderState.scale, renderState.scale);
            context.font = "bold " + fontSize + "px system-ui, sans-serif";
            context.textAlign = style?.align ?? "center";
            context.textBaseline = "middle";
            const textX =
              context.textAlign === "left"
                ? -maxWidth / 2
                : context.textAlign === "right"
                  ? maxWidth / 2
                  : 0;
            const measuredWidth = Math.min(
              maxWidth,
              Math.max(...lines.map((line) => context.measureText(line).width), 0),
            );
            const boxWidth = Math.min(maxWidth, measuredWidth + paddingX * 2);
            const boxX =
              context.textAlign === "left"
                ? -maxWidth / 2
                : context.textAlign === "right"
                  ? maxWidth / 2 - boxWidth
                  : -boxWidth / 2;
            const blockHeight = lines.length * lineHeight;
            if (style?.background && style.background !== "transparent") {
              context.fillStyle = style.background;
              context.fillRect(
                boxX,
                -blockHeight / 2 - paddingY,
                boxWidth,
                blockHeight + paddingY * 2,
              );
            }
            context.fillStyle = style?.color ?? clip.color ?? "#ffffff";
            context.shadowColor = "rgba(0,0,0,.8)";
            context.shadowBlur = 12;
            lines.forEach((line, index) => {
              context.fillText(
                line,
                textX,
                (index - (lines.length - 1) / 2) * lineHeight,
                maxWidth,
              );
            });
            context.restore();
          }
        }

        if (elapsed >= duration) {
          for (const element of media.values()) element.pause();
          recorder.stop();
          return;
        }
        raf = requestAnimationFrame(render);
      };
      recorder.onstop = () => {
        cancelAnimationFrame(raf);
        resolve(new Blob(chunks, { type: mimeType }));
      };
      recorder.onerror = () => {
        cancelAnimationFrame(raf);
        reject(new Error("Timeline export failed while recording."));
      };
      requestAnimationFrame(render);
    });
    return { blob, mimeType, extension: "webm" };
  } finally {
    for (const element of media.values()) {
      element.pause();
      element.removeAttribute("src");
      element.load();
    }
    canvasStream.getTracks().forEach((track) => track.stop());
    audioContext?.close().catch(() => undefined);
  }
}
