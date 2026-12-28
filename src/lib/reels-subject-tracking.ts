export type ReelsSubjectBox = { xmin: number; ymin: number; xmax: number; ymax: number };
export type ReelsSubjectDetection = { box: ReelsSubjectBox; label: string; score: number };
export type ReelsSubjectCropKeyframe = { time: number; x: number; y: number; zoom: number };

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, Number.isFinite(value) ? value : min));

export function chooseReelsSubjectDetection(
  detections: ReelsSubjectDetection[],
  previousCenter?: { x: number; y: number },
  previousLabel?: string,
): ReelsSubjectDetection | null {
  const valid = detections.filter((item) => {
    const { xmin, ymin, xmax, ymax } = item.box;
    return Number.isFinite(item.score) && item.score >= 0.2
      && [xmin, ymin, xmax, ymax].every(Number.isFinite)
      && xmax > xmin && ymax > ymin;
  });
  if (!valid.length) return null;
  const people = valid.filter((item) => item.label.toLowerCase().includes("person"));
  const pool = people.length ? people : valid;
  const sameClass = previousLabel ? pool.filter((item) => item.label === previousLabel) : [];
  const candidates = sameClass.length ? sameClass : pool;
  const centerOf = (item: ReelsSubjectDetection) => ({
    x: (item.box.xmin + item.box.xmax) / 2,
    y: (item.box.ymin + item.box.ymax) / 2,
  });
  return [...candidates].sort((a, b) => {
    const rank = (item: ReelsSubjectDetection) => {
      const area = Math.max(0, (item.box.xmax - item.box.xmin) * (item.box.ymax - item.box.ymin));
      if (!previousCenter) return item.score * 0.7 + Math.min(1, Math.sqrt(area) / 160) * 0.3;
      const center = centerOf(item);
      const distance = Math.hypot(center.x - previousCenter.x, center.y - previousCenter.y);
      const proximity = 1 - Math.min(1, distance / 180);
      return item.score * 0.58 + proximity * 0.42;
    };
    return rank(b) - rank(a);
  })[0];
}

export function getReelsSubjectCrop(
  detection: ReelsSubjectDetection,
  sampleWidth: number,
  sampleHeight: number,
  sourceWidth: number,
  sourceHeight: number,
  outputAspect: number,
  time: number,
): ReelsSubjectCropKeyframe {
  const safeWidth = Math.max(1, sourceWidth);
  const safeHeight = Math.max(1, sourceHeight);
  const sampleW = Math.max(1, sampleWidth);
  const sampleH = Math.max(1, sampleHeight);
  const aspect = Number.isFinite(outputAspect) && outputAspect > 0 ? outputAspect : 9 / 16;
  const sourceAspect = safeWidth / safeHeight;
  const baseWidth = sourceAspect > aspect ? safeHeight * aspect : safeWidth;
  const baseHeight = sourceAspect > aspect ? safeHeight : safeWidth / aspect;
  const boxWidth = Math.max(1, (detection.box.xmax - detection.box.xmin) / sampleW * safeWidth);
  const boxHeight = Math.max(1, (detection.box.ymax - detection.box.ymin) / sampleH * safeHeight);
  const desiredHeight = baseHeight * 0.55;
  const desiredWidth = baseWidth * 0.72;
  const zoom = clamp(Math.min(desiredHeight / boxHeight, desiredWidth / boxWidth) * 100, 100, 250);
  const cropWidth = baseWidth / (zoom / 100);
  const cropHeight = baseHeight / (zoom / 100);
  const centerX = (detection.box.xmin + detection.box.xmax) / (2 * sampleW) * safeWidth;
  const centerY = (detection.box.ymin + detection.box.ymax) / (2 * sampleH) * safeHeight;
  const maxX = Math.max(0, safeWidth - cropWidth);
  const maxY = Math.max(0, safeHeight - cropHeight);
  return {
    time: Math.max(0, Number.isFinite(time) ? time : 0),
    x: maxX > 0 ? clamp((centerX - cropWidth / 2) / maxX * 100, 0, 100) : 50,
    y: maxY > 0 ? clamp((centerY - cropHeight / 2) / maxY * 100, 0, 100) : 50,
    zoom,
  };
}
