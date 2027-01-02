import { describe, expect, it } from "vitest";
import { getPublicPortfolioLinks } from "./creator-portfolio-links";

describe("creator public portfolio links", () => {
  it("shows every configured HTTP(S) portfolio link with a safe label", () => {
    expect(getPublicPortfolioLinks([
      { title: "Music", url: "https://example.com/music" },
      { title: "", url: "https://example.com/press" },
      { title: "Store", url: "http://shop.example.com" },
    ])).toEqual([
      { title: "Music", url: "https://example.com/music/" },
      { title: "https://example.com/press", url: "https://example.com/press/" },
      { title: "Store", url: "http://shop.example.com/" },
    ]);
  });

  it("rejects script and malformed links without breaking the rest of the portfolio", () => {
    expect(getPublicPortfolioLinks([
      { title: "Unsafe", url: "javascript:alert(1)" },
      { title: "Broken", url: "not a URL" },
      { title: "Valid", url: "https://example.com/work/" },
    ])).toEqual([{ title: "Valid", url: "https://example.com/work/" }]);
  });

  it("caps public links at the profile editor's five-link limit", () => {
    expect(getPublicPortfolioLinks(Array.from({ length: 7 }, (_, index) => ({
      title: `Link ${index + 1}`,
      url: `https://example.com/${index + 1}`,
    })))).toHaveLength(5);
  });
});
