import { describe, expect, it } from "vitest";
import { getRecommendationReasons } from "./recommendation-explanation";

describe("getRecommendationReasons", () => {
  it("explains the concrete signals available for a recommended post", () => {
    expect(getRecommendationReasons({
      caption: "A new music production tutorial",
      tags: ["Music", "Audio"],
      createdAt: "2027-01-01T10:00:00.000Z",
      likes: 12,
      comments: [{ id: "c1" }],
      shares: 2,
      reposts: 1,
    }, ["music"], true, Date.parse("2027-01-01T12:00:00.000Z"))).toEqual([
      "You follow this creator",
      "Matches your interest: music",
      "Recently published",
      "People are engaging with this post",
    ]);
  });

  it("matches interests against tags without relying on caption wording", () => {
    expect(getRecommendationReasons({
      caption: "A quick tutorial",
      tags: ["MUSIC & AUDIO"],
      createdAt: "invalid",
      likes: 0,
      comments: [],
      shares: 0,
      reposts: 0,
    }, [" music & audio "], false, Date.now())).toEqual(["Matches your interest: music & audio"]);
  });

  it("does not match an interest inside an unrelated word", () => {
    expect(getRecommendationReasons({
      caption: "A party photo",
      tags: [],
      createdAt: "invalid",
      likes: 0,
      comments: [],
      shares: 0,
      reposts: 0,
    }, ["art"], false, Date.now())).toEqual([]);
  });

  it("does not invent a reason when no supported signal is available", () => {
    expect(getRecommendationReasons({
      caption: "A post",
      tags: [],
      createdAt: "invalid",
      likes: 0,
      comments: [],
      shares: 0,
      reposts: 0,
    }, [], false, Date.now())).toEqual([]);
  });
});
