import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CreatorPublishProgress } from "./CreatorPublishProgress";

describe("CreatorPublishProgress", () => {
  it("shows a circular percentage counter and accessible progress value", () => {
    render(<CreatorPublishProgress progress={37} status="Publishing your post..." />);
    expect(screen.getAllByText("37%")).toHaveLength(2);
    expect(screen.getByRole("progressbar", { name: "Publishing progress" }).getAttribute("aria-valuenow")).toBe("37");
    expect(screen.getByText("Publishing your post...")).toBeTruthy();
  });

  it("clamps displayed progress to the 1–100 percent range", () => {
    const { rerender } = render(<CreatorPublishProgress progress={0} status="Preparing..." />);
    expect(screen.getAllByText("1%")).toHaveLength(2);
    rerender(<CreatorPublishProgress progress={140} status="Finishing..." />);
    expect(screen.getAllByText("100%")).toHaveLength(2);
  });
});
