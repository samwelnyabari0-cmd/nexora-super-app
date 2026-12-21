import { describe, expect, it } from "vitest";
import {
  createCreatorMediaComposition,
  duplicateCreatorMediaSlide,
  moveCreatorMediaSlide,
  removeCreatorMediaSlide,
  replaceCreatorMediaSlide,
  selectCreatorMediaCover,
  updateCreatorMediaSlide,
  type CreatorMediaSlide,
} from "./creator-media-composition";

const slides: CreatorMediaSlide[] = [
  {
    id: "one",
    kind: "image",
    src: "one.jpg",
    frameRatio: "4:5",
    focalX: 20,
    focalY: 30,
    zoom: 1.5,
  },
  {
    id: "two",
    kind: "video",
    src: "two.mp4",
    frameRatio: "original",
    focalX: 50,
    focalY: 50,
    zoom: 1,
    coverSrc: "cover.jpg",
  },
];

describe("creator media composition", () => {
  it("creates normalized mixed-media slides and selects a default cover", () => {
    const result = createCreatorMediaComposition(slides);
    expect(result.slides).toHaveLength(2);
    expect(result.slides[0]).toMatchObject({ kind: "image", focalX: 20, zoom: 1.5 });
    expect(result.coverSlideId).toBe("one");
  });
  it("updates only the requested slide", () => {
    const result = updateCreatorMediaSlide(createCreatorMediaComposition(slides), "two", {
      zoom: 2.5,
      coverSrc: "new.jpg",
    });
    expect(result.slides[1]).toMatchObject({ zoom: 2.5, coverSrc: "new.jpg" });
    expect(result.slides[0]).toMatchObject({ ...slides[0], coverSrc: null });
  });
  it("reorders slides without changing the selected cover", () => {
    const result = moveCreatorMediaSlide(createCreatorMediaComposition(slides), "two", 0);
    expect(result.slides.map((slide) => slide.id)).toEqual(["two", "one"]);
    expect(result.coverSlideId).toBe("one");
  });
  it("selects a cover and replaces a slide with clean framing defaults", () => {
    const composition = createCreatorMediaComposition(slides);
    const selected = selectCreatorMediaCover(composition, "two");
    expect(selected.coverSlideId).toBe("two");
    const replaced = replaceCreatorMediaSlide(selected, "one", {
      kind: "video",
      src: "replacement.mp4",
    });
    expect(replaced.slides[0]).toMatchObject({
      kind: "video",
      src: "replacement.mp4",
      zoom: 1,
      focalX: 50,
      coverSrc: null,
    });
  });
  it("duplicates and removes slides while repairing the cover selection", () => {
    const duplicated = duplicateCreatorMediaSlide(
      createCreatorMediaComposition(slides),
      "one",
      "copy",
    );
    expect(duplicated.slides).toHaveLength(3);
    const removed = removeCreatorMediaSlide(duplicated, "one");
    expect(removed.slides.map((slide) => slide.id)).toEqual(["copy", "two"]);
    expect(removed.coverSlideId).toBe("copy");
  });
});