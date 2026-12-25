import type { ChronoClip, ChronoProject } from "./chrono-project";
import {
  getChronoAudioGain,
  getChronoClipRenderState,
  getChronoChromaKeyAlpha,
  getChronoAudioEqValues,
  getChronoClipFilter,
  getChronoEffectLayerFilter,
  getChronoEffectLayerMask,
} from "./chrono-render";

export function getChronoOverlayFrameBounds(width: number, height: number) {
  return { x: -width / 2, y: -height / 2, width, height };
}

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

type ChronoMediaScratch = {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
  maskCanvas: HTMLCanvasElement;
  maskContext: CanvasRenderingContext2D;
  effectCanvas: HTMLCanvasElement;
  effectContext: CanvasRenderingContext2D;
};

const chronoMediaScratch = new WeakMap<object, ChronoMediaScratch>();

function getChronoMediaScratch(source: CanvasImageSource): ChronoMediaScratch {
  const key = source as object;
  const existing = chronoMediaScratch.get(key);
  if (existing) return existing;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const maskCanvas = document.createElement("canvas");
  const maskContext = maskCanvas.getContext("2d");
  const effectCanvas = document.createElement("canvas");
  const effectContext = effectCanvas.getContext("2d");
  if (!context || !maskContext || !effectContext) {
    throw new Error("Canvas media processing is not supported in this browser.");
  }
  const scratch = { canvas, context, maskCanvas, maskContext, effectCanvas, effectContext };
  chronoMediaScratch.set(key, scratch);
  return scratch;
}

function drawChronoMediaFrame(
  context: CanvasRenderingContext2D,
  source: CanvasImageSource,
  x: number,
  y: number,
  width: number,
  height: number,
  clip: ChronoClip,
  localTime = 0,
) {
  const outputWidth = Math.max(1, Math.min(1280, Math.round(Math.abs(width))));
  const outputHeight = Math.max(1, Math.round(outputWidth * Math.abs(height / width)));
  const scratch = getChronoMediaScratch(source);
  const { canvas: mediaCanvas, context: mediaContext, maskCanvas, maskContext, effectCanvas, effectContext } = scratch;
  if (mediaCanvas.width !== outputWidth) mediaCanvas.width = outputWidth;
  if (mediaCanvas.height !== outputHeight) mediaCanvas.height = outputHeight;
  mediaContext.clearRect(0, 0, outputWidth, outputHeight);
  mediaContext.filter = "none";
  mediaContext.globalCompositeOperation = "source-over";
  mediaContext.drawImage(source, 0, 0, outputWidth, outputHeight);

  if (clip.chromaKey?.enabled) {
    let pixels: ImageData;
    try {
      pixels = mediaContext.getImageData(0, 0, outputWidth, outputHeight);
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
    mediaContext.putImageData(pixels, 0, 0);
  }

  const mask = clip.mask;
  if (mask && mask.shape !== "rectangle") {
    if (maskCanvas.width !== outputWidth) maskCanvas.width = outputWidth;
    if (maskCanvas.height !== outputHeight) maskCanvas.height = outputHeight;
    maskContext.clearRect(0, 0, outputWidth, outputHeight);
    maskContext.filter = "none";
    maskContext.globalCompositeOperation = "source-over";

    // The SVG preview uses a 100-unit viewBox and stdDeviation=feather/5.
    // Match that scale in Canvas pixels so feathering looks the same at export size.
    const feather = Math.max(0, Math.min(50, mask.feather ?? 0));
    const blur = (Math.min(outputWidth, outputHeight) / 100) * (feather / 5);
    if (mask.inverted) {
      maskContext.fillStyle = "#fff";
      maskContext.fillRect(0, 0, outputWidth, outputHeight);
      maskContext.globalCompositeOperation = "destination-out";
    }
    maskContext.fillStyle = "#fff";
    if (blur > 0) maskContext.filter = "blur(" + blur + "px)";

    const shape = mask.shape;
    maskContext.beginPath();
    if (shape === "circle") {
      maskContext.ellipse(outputWidth / 2, outputHeight / 2, outputWidth * 0.48, outputHeight * 0.48, 0, 0, Math.PI * 2);
    } else if (shape === "rounded") {
      maskContext.roundRect(1, 1, outputWidth - 2, outputHeight - 2, Math.min(outputWidth, outputHeight) * 0.12);
    } else {
      const points: Record<string, Array<[number, number]>> = {
        diamond: [[.5,.02],[.98,.5],[.5,.98],[.02,.5]],
        triangle: [[.5,.02],[.98,.98],[.02,.98]],
        hexagon: [[.25,.02],[.75,.02],[.98,.5],[.75,.98],[.25,.98],[.02,.5]],
        pentagon: [[.5,.02],[.98,.38],[.8,.98],[.2,.98],[.02,.38]],
        star: [[.5,.02],[.61,.35],[.98,.35],[.68,.57],[.79,.98],[.5,.73],[.21,.98],[.32,.57],[.02,.35],[.39,.35]],
        heart: [[.5,.94],[.08,.54],[.02,.38],[.06,.18],[.22,.08],[.38,.14],[.5,.31],[.62,.14],[.78,.08],[.94,.18],[.98,.38],[.92,.54]],
      };
      const vertices = points[shape] ?? [[0,0],[1,0],[1,1],[0,1]];
      maskContext.moveTo(vertices[0][0] * outputWidth, vertices[0][1] * outputHeight);
      vertices.slice(1).forEach(([px, py]) => maskContext.lineTo(px * outputWidth, py * outputHeight));
      maskContext.closePath();
    }
    maskContext.fill();
    maskContext.filter = "none";
    maskContext.globalCompositeOperation = "source-over";
    mediaContext.globalCompositeOperation = "destination-in";
    mediaContext.drawImage(maskCanvas, 0, 0);
    mediaContext.globalCompositeOperation = "source-over";
  }

  const previousFilter = context.filter;
  context.filter = getChronoClipFilter({ ...clip, effectLayers: [] }, localTime);
  context.drawImage(mediaCanvas, x, y, width, height);

  for (const layer of clip.effectLayers ?? []) {
    if (!layer.enabled) continue;
    const layerFilter = getChronoEffectLayerFilter(layer, localTime);
    if (layerFilter === "none") continue;
    if (effectCanvas.width !== outputWidth) effectCanvas.width = outputWidth;
    if (effectCanvas.height !== outputHeight) effectCanvas.height = outputHeight;
    effectContext.clearRect(0, 0, outputWidth, outputHeight);
    effectContext.filter = "none";
    effectContext.globalCompositeOperation = "source-over";
    effectContext.drawImage(mediaCanvas, 0, 0);

    const layerMask = getChronoEffectLayerMask(layer, clip.mask);
    if (layerMask && (layerMask.shape !== "rectangle" || layerMask.inverted)) {
      maskContext.clearRect(0, 0, outputWidth, outputHeight);
      maskContext.filter = "none";
      maskContext.globalCompositeOperation = "source-over";
      const feather = Math.max(0, Math.min(50, layerMask.feather ?? 0));
      const blur = (Math.min(outputWidth, outputHeight) / 100) * (feather / 5);
      if (layerMask.inverted) {
        maskContext.fillStyle = "#fff";
        maskContext.fillRect(0, 0, outputWidth, outputHeight);
        maskContext.globalCompositeOperation = "destination-out";
      }
      maskContext.fillStyle = "#fff";
      if (blur > 0) maskContext.filter = "blur(" + blur + "px)";
      const shape = layerMask.shape;
      maskContext.beginPath();
      if (shape === "circle") {
        maskContext.ellipse(outputWidth / 2, outputHeight / 2, outputWidth * 0.48, outputHeight * 0.48, 0, 0, Math.PI * 2);
      } else if (shape === "rounded") {
        maskContext.roundRect(1, 1, outputWidth - 2, outputHeight - 2, Math.min(outputWidth, outputHeight) * 0.12);
      } else if (shape !== "rectangle") {
        const points: Record<string, Array<[number, number]>> = {
          diamond: [[.5,.02],[.98,.5],[.5,.98],[.02,.5]],
          triangle: [[.5,.02],[.98,.98],[.02,.98]],
          hexagon: [[.25,.02],[.75,.02],[.98,.5],[.75,.98],[.25,.98],[.02,.5]],
          pentagon: [[.5,.02],[.98,.38],[.8,.98],[.2,.98],[.02,.38]],
          star: [[.5,.02],[.61,.35],[.98,.35],[.68,.57],[.79,.98],[.5,.73],[.21,.98],[.32,.57],[.02,.35],[.39,.35]],
          heart: [[.5,.94],[.08,.54],[.02,.38],[.06,.18],[.22,.08],[.38,.14],[.5,.31],[.62,.14],[.78,.08],[.94,.18],[.98,.38],[.92,.54]],
        };
        const vertices = points[shape] ?? [[0,0],[1,0],[1,1],[0,1]];
        maskContext.moveTo(vertices[0][0] * outputWidth, vertices[0][1] * outputHeight);
        vertices.slice(1).forEach(([px, py]) => maskContext.lineTo(px * outputWidth, py * outputHeight));
        maskContext.closePath();
      }
      maskContext.fill();
      maskContext.filter = "none";
      maskContext.globalCompositeOperation = "source-over";
      effectContext.globalCompositeOperation = "destination-in";
      effectContext.drawImage(maskCanvas, 0, 0);
      effectContext.globalCompositeOperation = "source-over";
    }
    context.filter = layerFilter;
    context.drawImage(effectCanvas, x, y, width, height);
  }
  context.filter = previousFilter;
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
      const localTime = Math.max(0, video.currentTime - clip.trim.start);
      const renderState = getChronoClipRenderState(clip, localTime);
      const scale = Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
      const width = video.videoWidth * scale;
      const height = video.videoHeight * scale;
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
      drawChronoMediaFrame(context, video, -width / 2, -height / 2, width, height, clip, elapsed / 1000 * (clip.speed ?? 1));
      context.restore();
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
  const overlayLayers = new Map<
    string,
    { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D }
  >();
  const getOverlayLayer = (clipId: string, width: number, height: number) => {
    let layer = overlayLayers.get(clipId);
    if (!layer) {
      const canvas = document.createElement("canvas");
      const layerContext = canvas.getContext("2d");
      if (!layerContext) throw new Error("Canvas overlay processing is not supported.");
      layer = { canvas, context: layerContext };
      overlayLayers.set(clipId, layer);
    }
    if (layer.canvas.width !== width) layer.canvas.width = width;
    if (layer.canvas.height !== height) layer.canvas.height = height;
    layer.context.setTransform(1, 0, 0, 1, 0, 0);
    layer.context.clearRect(0, 0, width, height);
    layer.context.globalAlpha = 1;
    layer.context.globalCompositeOperation = "source-over";
    layer.context.filter = "none";
    layer.context.shadowBlur = 0;
    layer.context.shadowColor = "transparent";
    return layer;
  };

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
                context.globalCompositeOperation = clip.blendMode ?? "source-over";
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
                  localTime,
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
            context.globalCompositeOperation = clip.blendMode ?? "source-over";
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
            drawChronoMediaFrame(context, image, -width / 2, -height / 2, width, height, clip, localTime);
            context.restore();
          } else if (clip.type === "overlay" && clip.shape) {
            const renderState = getChronoClipRenderState(clip, localTime);
            const { canvas: layer, context: layerContext } = getOverlayLayer(clip.id, canvas.width, canvas.height);
            const size = Math.max(1, Math.round(Math.min(canvas.width, canvas.height) * 0.24));
            const left = (canvas.width - size) / 2;
            const top = (canvas.height - size) / 2;
            layerContext.fillStyle = clip.color ?? "#22d3ee";
            if (clip.shape === "circle") {
              layerContext.beginPath();
              layerContext.arc(canvas.width / 2, canvas.height / 2, size / 2, 0, Math.PI * 2);
              layerContext.fill();
            } else if (clip.shape === "star") {
              layerContext.beginPath();
              for (let point = 0; point < 10; point += 1) {
                const radius = point % 2 === 0 ? size / 2 : size / 4;
                const angle = (Math.PI / 5) * point - Math.PI / 2;
                const x = canvas.width / 2 + Math.cos(angle) * radius;
                const y = canvas.height / 2 + Math.sin(angle) * radius;
                if (point === 0) layerContext.moveTo(x, y);
                else layerContext.lineTo(x, y);
              }
              layerContext.closePath();
              layerContext.fill();
            } else {
              layerContext.fillRect(left, top, size, size);
            }
            context.save();
            context.globalAlpha = renderState.opacity;
            context.globalCompositeOperation = clip.blendMode ?? "source-over";
            context.filter = renderState.filter;
            context.translate(
              canvas.width / 2 + (renderState.x / 100) * canvas.width,
              canvas.height / 2 + (renderState.y / 100) * canvas.height,
            );
            context.rotate((renderState.rotation * Math.PI) / 180);
            context.scale(renderState.scale, renderState.scale);
            const frame = getChronoOverlayFrameBounds(canvas.width, canvas.height);
            drawChronoMediaFrame(context, layer, frame.x, frame.y, frame.width, frame.height, clip, localTime);
            context.restore();
          } else if (clip.type === "text" && clip.text) {
            const renderState = getChronoClipRenderState(clip, localTime);
            const style = clip.textStyle;
            const fontSize = Math.round((style?.fontSize ?? 28) * (canvas.height / 420));
            const maxWidth = Math.max(1, Math.round(canvas.width * 0.86));
            const lines = clip.text.split(/\r?\n/).slice(0, 8);
            const lineHeight = fontSize * 1.2;
            const paddingX = fontSize * 0.45;
            const paddingY = fontSize * 0.25;
            const { canvas: layer, context: layerContext } = getOverlayLayer(clip.id, canvas.width, canvas.height);
            layerContext.font = "bold " + fontSize + "px system-ui, sans-serif";
            layerContext.textAlign = style?.align ?? "center";
            layerContext.textBaseline = "middle";
            const measuredWidth = Math.min(
              maxWidth,
              Math.max(...lines.map((line) => layerContext.measureText(line).width), 0),
            );
            const boxWidth = Math.min(maxWidth, measuredWidth + paddingX * 2);
            const boxX =
              layerContext.textAlign === "left"
                ? 0
                : layerContext.textAlign === "right"
                  ? canvas.width - boxWidth
                  : (canvas.width - boxWidth) / 2;
            const boxHeight = lines.length * lineHeight + paddingY * 2;
            if (style?.background && style.background !== "transparent") {
              layerContext.fillStyle = style.background;
              layerContext.fillRect(boxX, (canvas.height - boxHeight) / 2, boxWidth, boxHeight);
            }
            layerContext.fillStyle = style?.color ?? clip.color ?? "#ffffff";
            layerContext.shadowColor = "rgba(0,0,0,.8)";
            layerContext.shadowBlur = 12;
            const textX =
              layerContext.textAlign === "left"
                ? paddingX
                : layerContext.textAlign === "right"
                  ? canvas.width - paddingX
                  : canvas.width / 2;
            lines.forEach((line, index) => {
              layerContext.fillText(
                line,
                textX,
                canvas.height / 2 - boxHeight / 2 + paddingY + lineHeight / 2 + index * lineHeight,
                maxWidth - paddingX * 2,
              );
            });
            context.save();
            context.globalAlpha = renderState.opacity;
            context.globalCompositeOperation = clip.blendMode ?? "source-over";
            context.filter = renderState.filter;
            context.translate(
              canvas.width / 2 + (renderState.x / 100) * canvas.width,
              canvas.height / 2 + (renderState.y / 100) * canvas.height,
            );
            context.rotate((renderState.rotation * Math.PI) / 180);
            context.scale(renderState.scale, renderState.scale);
            drawChronoMediaFrame(
              context,
              layer,
              getChronoOverlayFrameBounds(canvas.width, canvas.height).x,
              getChronoOverlayFrameBounds(canvas.width, canvas.height).y,
              canvas.width,
              canvas.height,
              clip,
              localTime,
            );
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
