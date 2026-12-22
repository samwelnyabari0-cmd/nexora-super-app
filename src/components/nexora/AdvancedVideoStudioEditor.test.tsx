import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import AdvancedVideoStudioEditor from "./AdvancedVideoStudioEditor";

describe("AdvancedVideoStudioEditor", () => {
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
