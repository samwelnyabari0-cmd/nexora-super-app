import type { ReactNode } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NexoraBible } from "./NexoraBible";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, ...props }: { children: ReactNode; "aria-label"?: string; to?: string }) => <a href={props.to ?? "#"} aria-label={props["aria-label"]}>{children}</a>,
}));

describe("NexoraBible compact Sanctuary reader", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      return {
        ok: true,
        json: async () => url.includes("/data/")
          ? { verses: [{ verse: 1, text: "In the beginning was the Word, and the Word was with God, and the Word was God." }] }
          : { text: "In the beginning was the Word, and the Word was with God, and the Word was God." },
      } as Response;
    }));
  });

  afterEach(() => vi.unstubAllGlobals());

  it("keeps the compact edge-to-edge header, opaque filter bar and audio dock", () => {
    render(<NexoraBible syncState="synced" />);
    expect(screen.getByTestId("nexora-bible").className).toContain("rounded-none");
    expect(screen.getByTestId("bible-compact-header")).toBeTruthy();
    expect(screen.getByRole("link", { name: /back to mini-app store/i })).toBeTruthy();
    expect(screen.getByLabelText("Cloud synced")).toBeTruthy();
    expect(screen.getByTestId("bible-filter-toolbar").className).toContain("bg-[rgba(7,11,24,0.96)]");
    expect(screen.getByTestId("bible-audio-dock")).toBeTruthy();
    expect(screen.getByRole("button", { name: /clean reading mode/i })).toBeTruthy();
  });

  it("switches between single and parallel KJV/WEB reading", async () => {
    render(<NexoraBible />);
    expect((await screen.findAllByText("WEB", { selector: "span" })).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: /single translation/i }));
    await waitFor(() => expect(screen.queryByText("WEB", { selector: "span" })).toBeNull());
    expect(screen.getByText(/In the beginning was the Word/)).toBeTruthy();
  });

  it("opens an inline cross-reference and personal note drawer", async () => {
    render(<NexoraBible />);
    fireEvent.click(await screen.findByRole("button", { name: /show cross references for john 1:1/i }));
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
