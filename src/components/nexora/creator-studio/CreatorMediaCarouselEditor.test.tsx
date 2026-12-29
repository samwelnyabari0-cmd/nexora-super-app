import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CreatorMediaCarouselEditor } from "./CreatorMediaCarouselEditor";

vi.mock("@/components/nexora/AdvancedVideoStudioEditor", () => ({
  default: (props: { onExported: (file: Blob) => void }) => (
    <button type="button" data-testid="mock-advanced-video-editor" onClick={() => props.onExported(new Blob(["edited"], { type: "video/webm" }))}>
      Export edited video
    </button>
  ),
}));
const makeFiles = () => [new Blob(["first"], { type: "image/png" }), new Blob(["second item"], { type: "video/mp4" })];
const props = (files: Blob[]) => ({
  files, onFilesChange: vi.fn(), onReplaceFile: vi.fn(), onVideoCoverChange: vi.fn(), coverIndex: 0, onCoverIndexChange: vi.fn(),
  frameRatios: ["original", "original"] as any, onFrameRatiosChange: vi.fn(),
  focalPoints: [{x:50,y:50},{x:50,y:50}], onFocalPointsChange: vi.fn(),
  zooms: [1,1], onZoomsChange: vi.fn(), slideAdjustments: {}, onSlideAdjustmentsChange: vi.fn(), onVideoExported: vi.fn(),
});
describe("CreatorMediaCarouselEditor", () => {
  beforeEach(() => {
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
    vi.stubGlobal("URL", { ...URL, createObjectURL: vi.fn((blob: Blob) => "blob-" + blob.size), revokeObjectURL: vi.fn() });
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  it("renders a swipeable spatial deck with one snap-aligned frame per selected media item", () => {
    const files = makeFiles();
    render(<CreatorMediaCarouselEditor {...props(files)} />);
    const deck = screen.getByTestId("spatial-slide-deck");
    expect(deck).toHaveStyle({ scrollSnapType: "x mandatory" });
    expect(screen.getAllByTestId("spatial-slide")).toHaveLength(2);
    expect(screen.getAllByTestId("spatial-slide")[0]).toHaveStyle({ scrollSnapAlign: "start" });
  });
  it("shows advanced video editing only when a video slide is active in a multi-item deck", () => {
    const files = makeFiles();
    const p = props(files);
    render(<CreatorMediaCarouselEditor {...p} />);
    expect(screen.queryByTestId("multi-video-advanced-editor")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Select slide 2" }));
    expect(screen.getByTestId("multi-video-advanced-editor")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Export edited video" }));
    expect(p.onVideoExported).toHaveBeenCalledWith(expect.any(Blob), 1);
  });
    it("shows a selectable Chrono Suite track for every motion clip in a multi-video deck", () => {
    const files = [
      new Blob(["image"], { type: "image/png" }),
      new Blob(["video one"], { type: "video/mp4" }),
      new Blob(["video two"], { type: "video/webm" }),
    ];
    render(<CreatorMediaCarouselEditor {...props(files)} />);
    expect(screen.getByTestId("chrono-suite-timeline")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Select Chrono track 1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Select Chrono track 2" })).toBeTruthy();
  });

  it("applies the selected output ratio and zoom to the slide preview", () => {
    const files = makeFiles(), p = props(files);
    const view = render(<CreatorMediaCarouselEditor {...p} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Slide framing" }), { target: { value: "16:9" } });
    expect(p.onFrameRatiosChange).toHaveBeenCalledWith(["16:9", "original"]);
    p.frameRatios = ["16:9", "original"] as any;
    view.rerender(<CreatorMediaCarouselEditor {...p} />);
    expect((screen.getByTestId("slide-preview-frame") as HTMLElement).style.aspectRatio).toBe("16 / 9");
    fireEvent.change(screen.getByRole("slider", { name: "Slide zoom" }), { target: { value: "2" } });
    expect(p.onZoomsChange).toHaveBeenCalledWith([2, 1]);
  });
  it("keeps per-slide adjustment controls connected to persisted composition state", () => {
    const files = makeFiles(), p = props(files);
    render(<CreatorMediaCarouselEditor {...p} />);
    fireEvent.change(screen.getByRole("slider", { name: /Brightness/ }), { target: { value: "125" } });
    expect(p.onSlideAdjustmentsChange).toHaveBeenCalledWith({ 0: { brightness: 125, contrast: 100, saturation: 100, warmth: 0 } });
  });
  it("reorders slides and preserves their independent settings", () => {
    const files=makeFiles(), p=props(files);
    render(<CreatorMediaCarouselEditor {...p}/>);
    fireEvent.click(screen.getByRole("button", {name:"Select slide 2"}));
    fireEvent.click(screen.getByRole("button", {name:"Move slide left"}));
    expect(p.onFilesChange).toHaveBeenCalledWith([files[1],files[0]]);
    expect(p.onFrameRatiosChange).toHaveBeenCalled();
    expect(p.onFocalPointsChange).toHaveBeenCalled();
    expect(p.onZoomsChange).toHaveBeenCalled();
  });
  it("duplicates a selected slide and supports choosing a cover", () => {
    vi.stubGlobal("URL", { ...URL, createObjectURL: vi.fn((blob: Blob) => "blob-" + blob.size), revokeObjectURL: vi.fn() });
    const files=makeFiles(), p=props(files);
    render(<CreatorMediaCarouselEditor {...p}/>);
    fireEvent.click(screen.getByRole("button", {name:"Duplicate slide"}));
    expect(p.onFilesChange).toHaveBeenCalledWith([files[0],files[0],files[1]]);
    fireEvent.click(screen.getByRole("button", {name:"Set post cover"}));
    expect(p.onCoverIndexChange).toHaveBeenCalledWith(1);
  });
  it("removes the active slide", () => {
    vi.stubGlobal("URL", { ...URL, createObjectURL: vi.fn((blob: Blob) => "blob-" + blob.size), revokeObjectURL: vi.fn() });
    const files=makeFiles(), p=props(files);
    render(<CreatorMediaCarouselEditor {...p}/>);
    fireEvent.click(screen.getByRole("button", {name:"Select slide 2"}));
    fireEvent.click(screen.getByRole("button", {name:"Remove slide"}));
    expect(p.onFilesChange).toHaveBeenCalledWith([files[0]]);
  });

  it("exposes the deck-to-Reel split and Chrono controls for multiple motion clips", () => {
    const files = [
      new Blob(["image"], { type: "image/png" }),
      new Blob(["video one"], { type: "video/mp4" }),
      new Blob(["video two"], { type: "video/webm" }),
    ];
    const p: any = props(files);
    p.onExtractReel = vi.fn();
    p.contentType = "post";
    render(<CreatorMediaCarouselEditor {...p} tier="pro" />);
    fireEvent.click(screen.getByRole("button", { name: "Extract Reel" }));
    expect(p.onExtractReel).toHaveBeenCalledOnce();
    expect(screen.getByTestId("chrono-suite-timeline")).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: /Beat-grid snap/ })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: /Voice\/music ducking/ })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Scene bridge transition" })).toBeTruthy();
  });

  it("enforces the Free six-slide cap when duplicating", () => {
    const files = Array.from({ length: 6 }, (_, index) => new Blob([String(index)], { type: "image/png" }));
    const p = props(files);
    render(<CreatorMediaCarouselEditor {...p} tier="free" />);
    fireEvent.click(screen.getByRole("button", { name: "Duplicate slide" }));
    expect(p.onFilesChange).not.toHaveBeenCalled();
  });
});
