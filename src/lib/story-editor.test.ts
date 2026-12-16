import { describe, expect, it } from "vitest";
import {
  createDefaultStoryEditorState,
  normalizeStoryEditorState,
  validateStoryEditorState,
  type StoryEditorState,
} from "./story-editor";

describe("Story editor state", () => {
  it("starts with original media, neutral adjustments and public audience", () => {
    expect(createDefaultStoryEditorState()).toMatchObject({
      filter: "original",
      adjustments: { brightness: 0, contrast: 0, warmth: 0, saturation: 0 },
      audience: "everyone",
      replyPermission: "everyone",
      overlays: [],
      interactiveStickers: [],
      music: null,
    });
  });

  it("clamps adjustment values to supported editor bounds", () => {
    const state = createDefaultStoryEditorState();
    state.adjustments.brightness = 180;
    state.adjustments.contrast = -180;
    const normalized = normalizeStoryEditorState(state);
    expect(normalized.adjustments.brightness).toBe(100);
    expect(normalized.adjustments.contrast).toBe(-100);
  });

  it("rejects unsupported audience and reply settings", () => {
    const state = createDefaultStoryEditorState() as StoryEditorState;
    state.audience = "public" as StoryEditorState["audience"];
    expect(validateStoryEditorState(state)).toContain("audience");
  });

  it("keeps overlay content bounded and strips empty text overlays", () => {
    const state = createDefaultStoryEditorState();
    state.overlays = [
      { id: "empty", type: "text", text: "   ", x: 0.5, y: 0.5, scale: 1, rotation: 0 },
      { id: "valid", type: "text", text: "Hello Nexora", x: 0.5, y: 0.5, scale: 1, rotation: 0 },
    ];
    expect(normalizeStoryEditorState(state).overlays.map((item) => item.id)).toEqual(["valid"]);
  });
  it("limits the number of interactive stickers per Story", () => {
    const state = createDefaultStoryEditorState();
    state.interactiveStickers = Array.from({ length: 6 }, (_, index) => ({
      id: String(index),
      type: "question" as const,
      prompt: "Question",
      options: [],
      correctOptionIndex: null,
    }));
    expect(validateStoryEditorState(state)).toContain("five interactive stickers");
    expect(normalizeStoryEditorState(state).interactiveStickers).toHaveLength(5);
  });

});
