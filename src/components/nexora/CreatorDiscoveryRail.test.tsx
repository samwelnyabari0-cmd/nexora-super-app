import type { PropsWithChildren } from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CreatorDiscoveryRail } from "./CreatorDiscoveryRail";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, ...props }: PropsWithChildren<Record<string, unknown>>) => <a {...props}>{children}</a>,
}));

describe("CreatorDiscoveryRail orbit geometry", () => {
  it("keeps the add item and every creator in identical fixed square rings and columns", () => {
    render(<CreatorDiscoveryRail
      loading={false}
      people={[
        { id: "1", display_name: "Frankline Oga", handle: "franklineoga", avatar_url: null, account_type: "creator" },
        { id: "2", display_name: "Samwel", handle: "samwel", avatar_url: null, account_type: "creator" },
        { id: "3", display_name: "Samwel Nyabari", handle: "samwelnyabari", avatar_url: null, account_type: "creator" },
      ]}
    />);

    const rings = screen.getAllByTestId("creator-orbit-ring");
    const faces = screen.getAllByTestId("creator-orbit-face");
    const columns = screen.getAllByTestId("creator-orbit-column");

    expect(rings).toHaveLength(4);
    expect(faces).toHaveLength(4);
    expect(columns).toHaveLength(4);
    for (const ring of rings) {
      expect(ring).toHaveStyle({ width: "64px", height: "64px", flexShrink: "0" });
    }
    for (const face of faces) {
      expect(face).toHaveStyle({ width: "53px", height: "53px" });
      expect(face.className).toContain("overflow-hidden");
    }
    for (const column of columns) {
      expect(column).toHaveStyle({ width: "76px", flexShrink: "0" });
    }
  });
});
