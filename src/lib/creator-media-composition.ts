import { normalizeMediaFraming, type MediaFrameRatio } from "./media-framing";

export type CreatorMediaSlide = {
  id: string;
  kind: "image" | "video";
  src: string;
  frameRatio: MediaFrameRatio;
  focalX: number;
  focalY: number;
  zoom: number;
  coverSrc?: string | null;
};
export type CreatorMediaComposition = {
  version: 1;
  slides: CreatorMediaSlide[];
  coverSlideId: string | null;
};

export function createCreatorMediaComposition(
  slides: CreatorMediaSlide[],
): CreatorMediaComposition {
  const normalized = slides.map((slide) => ({
    ...slide,
    ...normalizeMediaFraming(slide),
    coverSrc: slide.kind === "video" ? (slide.coverSrc ?? null) : null,
  }));
  return { version: 1, slides: normalized, coverSlideId: normalized[0]?.id ?? null };
}

export function updateCreatorMediaSlide(
  composition: CreatorMediaComposition,
  id: string,
  patch: Partial<Omit<CreatorMediaSlide, "id">>,
): CreatorMediaComposition {
  return {
    ...composition,
    slides: composition.slides.map((slide) =>
      slide.id === id
        ? { ...slide, ...patch, ...normalizeMediaFraming({ ...slide, ...patch }) }
        : slide,
    ),
  };
}

export function moveCreatorMediaSlide(
  composition: CreatorMediaComposition,
  id: string,
  targetIndex: number,
): CreatorMediaComposition {
  const from = composition.slides.findIndex((slide) => slide.id === id);
  if (from < 0 || composition.slides.length < 2) return composition;
  const slides = [...composition.slides];
  const [slide] = slides.splice(from, 1);
  slides.splice(Math.max(0, Math.min(slides.length, Math.trunc(targetIndex))), 0, slide);
  return { ...composition, slides };
}

export function duplicateCreatorMediaSlide(
  composition: CreatorMediaComposition,
  id: string,
  newId: string,
): CreatorMediaComposition {
  const index = composition.slides.findIndex((slide) => slide.id === id);
  if (index < 0 || composition.slides.some((slide) => slide.id === newId)) return composition;
  const slides = [...composition.slides];
  slides.splice(index + 1, 0, { ...slides[index], id: newId });
  return { ...composition, slides };
}

export function removeCreatorMediaSlide(
  composition: CreatorMediaComposition,
  id: string,
): CreatorMediaComposition {
  const slides = composition.slides.filter((slide) => slide.id !== id);
  return {
    ...composition,
    slides,
    coverSlideId:
      composition.coverSlideId === id ? (slides[0]?.id ?? null) : composition.coverSlideId,
  };
}

export function selectCreatorMediaCover(
  composition: CreatorMediaComposition,
  id: string,
): CreatorMediaComposition {
  if (!composition.slides.some((slide) => slide.id === id)) return composition;
  return { ...composition, coverSlideId: id };
}

export function replaceCreatorMediaSlide(
  composition: CreatorMediaComposition,
  id: string,
  replacement: Pick<CreatorMediaSlide, "kind" | "src">,
): CreatorMediaComposition {
  return {
    ...composition,
    slides: composition.slides.map((slide) =>
      slide.id === id
        ? {
            ...slide,
            ...replacement,
            frameRatio: "original",
            focalX: 50,
            focalY: 50,
            zoom: 1,
            coverSrc: null,
          }
        : slide,
    ),
  };
}