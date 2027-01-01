import { describe, expect, it } from "vitest";
import { getCreatorProfileReadiness } from "./creator-profile-readiness";

describe("creator profile readiness", () => {
  it("identifies the profile details that help audiences recognise a creator", () => {
    const result = getCreatorProfileReadiness({
      displayName: "Samwel Nyabari",
      handle: "samwelnyabari",
      bio: "Music creator sharing original songs, production tips and behind-the-scenes work.",
      avatarUrl: "https://cdn.example.com/avatar.jpg",
      category: "music",
      bioLinks: [{ title: "My music", url: "https://example.com/music" }],
    });

    expect(result.tasks.map(({ id, complete }) => [id, complete])).toEqual([
      ["avatar", true],
      ["display-name", true],
      ["handle", true],
      ["bio", true],
      ["category", true],
      ["portfolio-link", true],
    ]);
    expect(result).toMatchObject({ completed: 6, total: 6, percent: 100 });
  });

  it("keeps incomplete profile guidance actionable without treating privacy as a defect", () => {
    const result = getCreatorProfileReadiness({
      displayName: "A",
      handle: "",
      bio: "",
      avatarUrl: null,
      category: "",
      bioLinks: [],
    });

    expect(result.tasks.filter((task) => !task.complete).map((task) => task.id)).toEqual([
      "avatar", "display-name", "handle", "bio", "category", "portfolio-link",
    ]);
    expect(result.percent).toBe(0);
  });
});
