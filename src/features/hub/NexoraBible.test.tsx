import type { ReactNode } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NexoraBible } from "./NexoraBible";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}));

describe("NexoraBible compact Sanctuary reader", () => {
  beforeEach(() => localStorage.clear());

  it("keeps the compact header, action controls and audio dock in the reader shell", () => {
    render(<NexoraBible />);
    expect(screen.getByTestId("bible-compact-header")).toBeTruthy();
    expect(screen.getByTestId("bible-audio-dock")).toBeTruthy();
    expect(screen.getByRole("button", { name: /clean reading mode/i })).toBeTruthy();
  });

  it("switches between single and parallel KJV/WEB reading", () => {
    render(<NexoraBible />);
    expect(screen.getAllByText("WEB", { selector: "span" }).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: /single translation/i }));
    expect(screen.queryByText("WEB", { selector: "span" })).toBeNull();
    expect(screen.getByText(/In the beginning was the Word/)).toBeTruthy();
  });

  it("opens an inline cross-reference and personal note drawer", () => {
    render(<NexoraBible />);
    fireEvent.click(screen.getByRole("button", { name: /show cross references for john 1:1/i }));
    expect(screen.getByText("Genesis 1:1")).toBeTruthy();
    expect(screen.getByLabelText("Margin note for John 1:1")).toBeTruthy();
  });

  it("offers the four audio speeds and a 15-minute sleep timer", () => {
    render(<NexoraBible />);
    const speed = screen.getByRole("button", { name: /audio speed/i });
    fireEvent.click(speed);
    fireEvent.click(speed);
    fireEvent.click(speed);
    expect(screen.getByText("0.75×")).toBeTruthy();
    expect(screen.getByRole("button", { name: /15 minute sleep timer/i })).toBeTruthy();
  });
});
