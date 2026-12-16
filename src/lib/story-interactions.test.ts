import { describe, expect, it } from "vitest";
import { validateStoryStickerDraft, type StoryStickerDraft } from "./story-interactions";

describe("Story interactive stickers", () => {
  it("requires two to four poll options", () => {
    const sticker: StoryStickerDraft = { type: "poll", prompt: "Choose", options: ["A"], correctOptionIndex: null };
    expect(validateStoryStickerDraft(sticker)).toContain("2–4");
  });

  it("requires a valid correct answer for quizzes", () => {
    const sticker: StoryStickerDraft = { type: "quiz", prompt: "Correct?", options: ["A", "B"], correctOptionIndex: 3 };
    expect(validateStoryStickerDraft(sticker)).toContain("correct");
  });

  it("does not allow options on question stickers", () => {
    const sticker: StoryStickerDraft = { type: "question", prompt: "Ask me", options: ["A"], correctOptionIndex: null };
    expect(validateStoryStickerDraft(sticker)).toContain("options");
  });

  it("accepts a valid question sticker", () => {
    const sticker: StoryStickerDraft = { type: "question", prompt: "Ask me anything", options: [], correctOptionIndex: null };
    expect(validateStoryStickerDraft(sticker)).toBeNull();
  });
});
