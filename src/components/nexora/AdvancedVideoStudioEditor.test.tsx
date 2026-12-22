import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import AdvancedVideoStudioEditor, { snapToBeat } from "./AdvancedVideoStudioEditor";

describe("AdvancedVideoStudioEditor", () => {\n  it("snaps trim times to beat, eighth-note and sixteenth-note grids", () => {\n    expect(snapToBeat(1.12, 120)).toBeCloseTo(1);\n    expect(snapToBeat(0.62, 120, 2)).toBeCloseTo(0.5);\n    expect(snapToBeat(0.38, 120, 4)).toBeCloseTo(0.375);\n    expect(snapToBeat(1, 0)).toBeCloseTo(1);\n  });\n\n  it("offers tempo and subdivision controls in the trim panel", () => {\n    render(<AdvancedVideoStudioEditor videoSrc="blob:video" onExported={vi.fn()} />);\n    expect(screen.getByRole("checkbox", { name: "Snap trim to beat grid" })).toBeTruthy();\n    expect(screen.getByRole("spinbutton", { name: "Beat grid BPM" })).toBeTruthy();\n    expect(screen.getByRole("combobox", { name: "Beat grid division" })).toBeTruthy();\n  });
  it("offers voiceover-aware background music ducking in the audio mixer", () => {
    render(<AdvancedVideoStudioEditor videoSrc="blob:video" onExported={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Audio/ }));
    const ducking = screen.getByRole("checkbox", { name: "Duck music under voiceover" }) as HTMLInputElement;
    expect(ducking.checked).toBe(true);
    fireEvent.click(ducking);
    expect(ducking.checked).toBe(false);
  });

  it("exposes playback speed and mirror controls for exported clips", () => {
    render(<AdvancedVideoStudioEditor videoSrc="blob:video" onExported={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Speed/ }));
    const speed = screen.getByRole("combobox", { name: "Playback speed" }) as HTMLSelectElement;
    fireEvent.change(speed, { target: { value: "1.5" } });
    expect(speed.value).toBe("1.5");
    const mirror = screen.getByRole("checkbox", { name: "Mirror horizontally" }) as HTMLInputElement;
    fireEvent.click(mirror);
    expect(mirror.checked).toBe(true);
  });
});
