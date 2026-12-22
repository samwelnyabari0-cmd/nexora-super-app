import { fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NexoraBible } from "./NexoraBible";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, ...props }: PropsWithChildren<Record<string, unknown>>) => <a {...props}>{children}</a>,
}));

describe("NexoraBible Sanctuary", () => {
  beforeEach(() => localStorage.clear());

  it("keeps the compact header and audio dock while rendering a scrollable verse list", () => {
    render(<NexoraBible />);
    expect(screen.getByTestId("bible-compact-header")).toBeInTheDocument();
    expect(screen.getByTestId("bible-verse-list")).toHaveClass("min-h-0", "overflow-y-auto");
    expect(screen.getByTestId("bible-audio-dock")).toBeInTheDocument();
  });

  it("switches to clean reading mode and hides verse action controls", () => {
    render(<NexoraBible />);
    fireEvent.click(screen.getByRole("button", { name: /clean reading/i }));
    expect(screen.getByTestId("nexora-bible")).toHaveAttribute("data-reading-mode", "clean");
    expect(screen.queryByRole("button", { name: /highlight john 1 cyan/i })).not.toBeInTheDocument();
  });

  it("toggles KJV and WEB parallel reading", () => {
    render(<NexoraBible />);
    expect(screen.getAllByText("WEB", { exact: true })).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: /show kjv only/i }));
    expect(screen.queryByText("WEB", { exact: true })).not.toBeInTheDocument();
    expect(screen.getByText(/In the beginning was the Word/)).toBeInTheDocument();
  });

  it("opens an inline cross-reference drawer from the verse reference", () => {
    render(<NexoraBible />);
    fireEvent.click(screen.getByRole("button", { name: /cross references for john 1:1/i }));
    expect(screen.getByTestId("bible-cross-reference-john-1")).toBeInTheDocument();
  });

  it("exposes playback speed and a sleep timer without leaving the audio dock", () => {
    render(<NexoraBible />);
    fireEvent.click(screen.getByRole("button", { name: /playback speed/i }));
    fireEvent.click(screen.getByRole("button", { name: /playback speed/i }));
    expect(screen.getByRole("button", { name: "2x" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /15 minute sleep timer/i }));
    expect(screen.getByText(/Sleep timer · 15m/)).toBeInTheDocument();
  });
});
