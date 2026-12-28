export type ReelsRatio = "9:16" | "4:5" | "1:1" | "16:9" | "3:4" | "4:3" | "2:3" | "source";
export type ReelsTransition = "none" | "fade" | "flash";
export type ReelsEffectPreset = "none" | "cinematic" | "vivid" | "mono" | "warm";

export type ReelsAudioTiming = {
  offset: number;
  trimStart: number;
  trimEnd: number;
  gain: number;
  fadeIn: number;
  fadeOut: number;
  muted: boolean;
};

export type ReelsAudioSchedule = {
  startDelay: number;
  bufferOffset: number;
  duration: number;
  gain: number;
  initialGain: number;
  fadeInDuration: number;
  fadeOutStart: number;
  fadeOutDuration: number;
};

export type ReelsColorAdjustments = {
  brightness: number;
  contrast: number;
  saturation: number;
  blur: number;
};

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));

export function getReelsRatioValue(
  ratio: ReelsRatio,
  sourceWidth = 9,
  sourceHeight = 16,
): number {
  if (ratio === "source") {
    return sourceWidth > 0 && sourceHeight > 0 ? sourceWidth / sourceHeight : 9 / 16;
  }
  const [width, height] = ratio.split(":").map(Number);
  return width > 0 && height > 0 ? width / height : 9 / 16;
}

export function getReelsAudioSchedule(
  track: ReelsAudioTiming,
  timelineStart: number,
  timelineEnd: number,
): ReelsAudioSchedule | null {
  const windowStart = Math.max(0, Number.isFinite(timelineStart) ? timelineStart : 0);
  const windowEnd = Math.max(0, Number.isFinite(timelineEnd) ? timelineEnd : 0);
  const offset = Math.max(0, Number.isFinite(track.offset) ? track.offset : 0);
  const trimStart = Math.max(0, Number.isFinite(track.trimStart) ? track.trimStart : 0);
  const trimEnd = Math.max(trimStart, Number.isFinite(track.trimEnd) ? track.trimEnd : trimStart);
  const audioStart = offset + trimStart;
  const audioEnd = offset + trimEnd;
  const activeStart = Math.max(windowStart, audioStart);
  const activeEnd = Math.min(windowEnd, audioEnd);
  const duration = activeEnd - activeStart;

  if (duration <= 0.001) return null;

  const elapsed = activeStart - audioStart;
  const requestedFadeIn = clamp(track.fadeIn, 0, 10);
  const requestedFadeOut = clamp(track.fadeOut, 0, 10);
  const clipDuration = audioEnd - audioStart;
  const fadeScale =
    requestedFadeIn + requestedFadeOut > clipDuration
      ? clipDuration / (requestedFadeIn + requestedFadeOut)
      : 1;
  const fadeIn = requestedFadeIn * fadeScale;
  const fadeOut = requestedFadeOut * fadeScale;
  const remainingFadeIn = Math.min(duration, Math.max(0, fadeIn - elapsed));
  const fadeOutBoundary = audioEnd - fadeOut;
  const fadeOutStart = Math.max(0, fadeOutBoundary - activeStart);
  const fadeOutDuration = Math.max(
    0,
    Math.min(fadeOut, activeEnd - Math.max(activeStart, fadeOutBoundary)),
  );
  const gain = track.muted ? 0 : clamp(track.gain, 0, 2);
  const fadeInGain = fadeIn > 0 ? clamp(elapsed / fadeIn, 0, 1) : 1;
  const fadeOutGain =
    fadeOut > 0 && activeStart > fadeOutBoundary
      ? clamp((audioEnd - activeStart) / fadeOut, 0, 1)
      : 1;

  return {
    startDelay: activeStart - windowStart,
    bufferOffset: trimStart + elapsed,
    duration,
    gain,
    initialGain: gain * fadeInGain * fadeOutGain,
    fadeInDuration: remainingFadeIn,
    fadeOutStart,
    fadeOutDuration,
  };
}

export function getReelsPreviewOpacity(
  time: number,
  start: number,
  end: number,
  transition: ReelsTransition,
  transitionDuration: number,
  playing: boolean,
): number {
  // A paused clip at its in-point must show its first frame. The transition
  // fade is still applied as soon as playback starts.
  if (!playing && Math.abs(time - start) < 0.05) return 1;
  return getReelsFrameOpacity(time, start, end, transition, transitionDuration);
}

export function getReelsFinalFrameTime(start: number, end: number, frameRate = 30): number {
  const safeStart = Number.isFinite(start) ? Math.max(0, start) : 0;
  const safeEnd = Number.isFinite(end) ? Math.max(safeStart, end) : safeStart;
  const safeRate = Number.isFinite(frameRate) ? Math.max(1, Math.min(120, frameRate)) : 30;
  return Math.max(safeStart, safeEnd - 1 / safeRate);
}

export type ReelsCrop = { x: number; y: number; zoom: number };
export type ReelsCropKeyframe = ReelsCrop & { time: number };

export function getReelsCropAt(
  time: number,
  keyframes: ReelsCropKeyframe[],
  fallback: ReelsCrop,
): ReelsCrop {
  const clampCrop = (crop: ReelsCrop): ReelsCrop => ({
    x: Math.max(0, Math.min(100, crop.x)),
    y: Math.max(0, Math.min(100, crop.y)),
    zoom: Math.max(100, Math.min(300, crop.zoom)),
  });
  if (!keyframes.length) return clampCrop(fallback);
  const sorted = [...keyframes].sort((a, b) => a.time - b.time);
  if (time <= sorted[0].time) return clampCrop(sorted[0]);
  if (time >= sorted[sorted.length - 1].time) return clampCrop(sorted[sorted.length - 1]);
  const rightIndex = sorted.findIndex((frame) => frame.time >= time);
  const left = sorted[rightIndex - 1];
  const right = sorted[rightIndex];
  const linearProgress = (time - left.time) / Math.max(0.001, right.time - left.time);
  const progress = linearProgress * linearProgress * (3 - 2 * linearProgress);
  const mix = (a: number, b: number) => a + (b - a) * progress;
  return clampCrop({
    x: mix(left.x, right.x),
    y: mix(left.y, right.y),
    zoom: mix(left.zoom, right.zoom),
  });
}

export function getReelsFrameOpacity(
  time: number,
  start: number,
  end: number,
  transition: ReelsTransition,
  transitionDuration: number,
): number {
  if (transition === "none" || end <= start) return 1;
  const duration = clamp(transitionDuration, 0.05, Math.max(0.05, (end - start) / 2));
  const fadeIn = clamp((time - start) / duration, 0, 1);
  const fadeOut = clamp((end - time) / duration, 0, 1);
  return Math.min(fadeIn, fadeOut);
}

export function getReelsExportDimensions(
  aspectRatio: number,
  maxEdge = 720,
): { width: number; height: number } {
  const safeAspect = Number.isFinite(aspectRatio) && aspectRatio > 0 ? aspectRatio : 9 / 16;
  const edge = Math.max(2, Math.floor(maxEdge / 2) * 2);
  if (safeAspect >= 1) {
    return { width: edge, height: Math.max(2, Math.round((edge / safeAspect) / 2) * 2) };
  }
  return { width: Math.max(2, Math.round((edge * safeAspect) / 2) * 2), height: edge };
}

export function getReelsMimeType(
  isTypeSupported: (mimeType: string) => boolean,
): string | null {
  const candidates = [
    "video/mp4",
    "video/mp4;codecs=avc1.42E01E",
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
  ];
  return candidates.find((mimeType) => {
    try {
      return isTypeSupported(mimeType);
    } catch {
      return false;
    }
  }) ?? null;
}

export function getReelsVideoFilter(
  preset: ReelsEffectPreset,
  adjustments: ReelsColorAdjustments,
): string {
  const presets: Record<ReelsEffectPreset, { brightness: number; contrast: number; saturation: number; sepia: number; grayscale: number }> = {
    none: { brightness: 1, contrast: 1, saturation: 1, sepia: 0, grayscale: 0 },
    cinematic: { brightness: 0.98, contrast: 1.12, saturation: 0.88, sepia: 0.05, grayscale: 0 },
    vivid: { brightness: 1.04, contrast: 1.16, saturation: 1.28, sepia: 0, grayscale: 0 },
    mono: { brightness: 1, contrast: 1.12, saturation: 0, sepia: 0, grayscale: 1 },
    warm: { brightness: 1.04, contrast: 1.02, saturation: 1.1, sepia: 0.16, grayscale: 0 },
  };
  const base = presets[preset];
  const brightness = clamp(adjustments.brightness, 50, 150) / 100;
  const contrast = clamp(adjustments.contrast, 50, 150) / 100;
  const saturation = clamp(adjustments.saturation, 0, 200) / 100;
  const blur = clamp(adjustments.blur, 0, 12);
  return [
    "brightness(" + (base.brightness * brightness).toFixed(3) + ")",
    "contrast(" + (base.contrast * contrast).toFixed(3) + ")",
    "saturate(" + (base.saturation * saturation).toFixed(3) + ")",
    "sepia(" + base.sepia.toFixed(3) + ")",
    "grayscale(" + base.grayscale.toFixed(3) + ")",
    "blur(" + blur.toFixed(1) + "px)",
  ].join(" ");
}
