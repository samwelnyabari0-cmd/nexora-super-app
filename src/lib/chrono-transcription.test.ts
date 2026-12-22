import { describe, expect, it } from "vitest";
import { splitChronoTranscript } from "./chrono-transcription";

describe("splitChronoTranscript", () => {
  it("maps model timestamps to the selected clip and respects source trim", () => {
    const result = splitChronoTranscript(
      [
        { text: "before trim", start: 0, end: 1.5 },
        { text: "hello world", start: 2.2, end: 3.4 },
        { text: "after clip", start: 20, end: 21 },
      ],
      5,
      10,
      2,
    );
    expect(result).toHaveLength(1);
    expect(result[0].text).toBe("hello world");
    expect(result[0].start).toBeCloseTo(5.2);
    expect(result[0].duration).toBeCloseTo(1.2);
  });

  it("drops empty and invalid transcript chunks", () => {
    expect(
      splitChronoTranscript(
        [
          { text: "  ", start: 0, end: 2 },
          { text: "invalid", start: 3, end: 2 },
        ],
        0,
        10,
      ),
    ).toEqual([]);
  });
});
