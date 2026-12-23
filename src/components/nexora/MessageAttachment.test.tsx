import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MessageAttachment } from "./MessageAttachment";

describe("MessageAttachment", () => {
  it("opens an image in the shared media viewer", () => {
    render(<MessageAttachment url="https://cdn.example.test/photo.jpg" fileName="photo.jpg" mimeType="image/jpeg" />);
    fireEvent.click(screen.getByRole("button", { name: /preview photo\.jpg/i }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByRole("img", { name: "photo.jpg" })).toBeTruthy();
  });

  it("opens videos with native playback controls and exposes download", () => {
    render(<MessageAttachment url="https://cdn.example.test/clip.mp4" fileName="clip.mp4" mimeType="video/mp4" />);
    fireEvent.click(screen.getByRole("button", { name: /preview clip\.mp4/i }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(document.querySelector("video[controls]")).toBeTruthy();
    expect(screen.getByRole("button", { name: /download clip\.mp4/i })).toBeTruthy();
  });
});
