import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import CreatorStudioMobileFlow from "./CreatorStudioMobileFlow";

vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }));
vi.mock("@/lib/creator-preview-settings", () => ({ useCreatorPreviewSettings: () => ({ videoPreload: "metadata" }) }));
vi.mock("@/components/nexora/StudioCapture", () => ({ StudioCapture: () => null }));
vi.mock("@/components/nexora/CaptionExperience", () => ({
  CaptionField: (props: { value: string; onChange: (value: string) => void }) => (
    <textarea aria-label="Caption input" value={props.value} onChange={(event) => props.onChange(event.target.value)} />
  ),
}));
vi.mock("@/components/nexora/CollabInvitePicker", () => ({
  CollabInvitePicker: (props: { selectedIds: string[]; onChange: (ids: string[]) => void }) => (
    <button type="button" onClick={() => props.onChange([...props.selectedIds, "collaborator-1"])}>Add test collaborator</button>
  ),
}));

const baseProps = {
  userPlan: "free",
  media: "blob:test-image",
  mediaType: "image/png",
  selectedMediaCount: 1,
  frameRatio: "1:1",
  onFrameRatioChange: vi.fn(),
  filter: "original",
  onFilterChange: vi.fn(),
  filterIntensity: 80,
  onFilterIntensityChange: vi.fn(),
  previewFilter: "none",
  contentType: "post",
  onContentTypeChange: vi.fn(),
  userId: "creator-1",
  selectedCollaboratorIds: [],
  onCollaboratorsChange: vi.fn(),
  drafts: [],
  onRestoreDraft: vi.fn(),
  onCapture: vi.fn(),
  onCaptureError: vi.fn(),
  onUploadFiles: vi.fn(),
  onAppendFiles: vi.fn(),
  accept: "image/*,video/*",
  onNewComposition: vi.fn(),
  onRemoveMedia: vi.fn(),
  caption: "",
  onCaptionChange: vi.fn(),
  tags: "creators",
  onTagsChange: vi.fn(),
  audience: "public",
  onAudienceChange: vi.fn(),
  shareToAcademicHub: false,
  onShareToAcademicHubChange: vi.fn(),
  uploadLimits: "Free creator upload limits",
  error: "",
  note: "",
  uploadProgress: null,
  uploadStatus: "",
  publishDisabled: false,
  saveDraftDisabled: false,
  onPublish: vi.fn(),
  onSaveDraft: vi.fn(),
  onCancel: vi.fn(),
};

describe("NEXORA Spatial Forge", () => {
  it("moves through Media selection, Media editor and Review & publish", () => {
    render(<CreatorStudioMobileFlow {...(baseProps as any)} />);
    expect(screen.getByText(/Select media/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Continue to edit|Review post/ }));
    expect(screen.getAllByText(/Edit media/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: /Review post/ }));
    expect(screen.getByText(/Review & publish/)).toBeTruthy();
  });

  it("shows the mixed-media carousel during initial media selection", () => {
    render(<CreatorStudioMobileFlow {...(baseProps as any)} selectedMediaCount={3} advancedEditor={<div data-testid="mixed-media-carousel">Mixed media carousel</div>} />);
    expect(screen.getByTestId("mixed-media-carousel")).toBeTruthy();
    expect(screen.getByText(/Select media/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Continue to edit/ })).toBeEnabled();
  });

  it("resolves mixed media into a live deck tray with per-type counts", () => {
    const mediaFiles = [
      new File(["a"], "a.jpg", { type: "image/jpeg" }),
      new File(["b"], "b.jpg", { type: "image/jpeg" }),
      new File(["c"], "c.mp4", { type: "video/mp4" }),
      new File(["d"], "d.mp4", { type: "video/mp4" }),
      new File(["e"], "e.mp4", { type: "video/mp4" }),
    ];
    render(<CreatorStudioMobileFlow {...(baseProps as any)} mediaFiles={mediaFiles} selectedMediaCount={5} advancedEditor={<div>Deck</div>} />);
    expect(screen.getByTestId("aurora-deck-resolver")).toBeTruthy();
    expect(screen.getByText("2 IMG")).toBeTruthy();
    expect(screen.getByText("3 VID")).toBeTruthy();
    expect(screen.getByText(/DECK READY/)).toBeTruthy();
  });

  it("keeps single-media intake free of deck resolver chrome", () => {
    render(<CreatorStudioMobileFlow {...(baseProps as any)} selectedMediaCount={1} />);
    expect(screen.queryByTestId("aurora-deck-resolver")).toBeNull();
  });

  it("opens the Studio tab when a multi-item composition is ready", () => {
    render(<CreatorStudioMobileFlow {...(baseProps as any)} advancedEditor={<div>Carousel composition controls</div>} />);
    fireEvent.click(screen.getByRole("button", { name: /Continue to edit|Review post/ }));
    expect(screen.getByText("Carousel composition controls")).toBeTruthy();
  });

  it("shows an Add slide action in Lens for a single-item composition", () => {
    const onAppendFiles = vi.fn();
    render(<CreatorStudioMobileFlow {...(baseProps as any)} onAppendFiles={onAppendFiles} advancedEditor={<div>Carousel editor · 1 slide</div>} />);
    fireEvent.click(screen.getByRole("button", { name: /Continue to edit|Review post/ }));
    expect(screen.getByText("Carousel editor · 1 slide")).toBeTruthy();
    const addSlide = screen.getByRole("button", { name: /Add slide/ });
    expect(addSlide).toBeTruthy();
    fireEvent.click(addSlide);
    const input = screen.getByLabelText("Add carousel slides") as HTMLInputElement;
    const file = new File(["slide"], "slide.png", { type: "image/png" });
    fireEvent.change(input, { target: { files: [file] } });
    expect(onAppendFiles).toHaveBeenCalledWith([file]);
  });

  it("appends additional media from the initial selection screen", () => {
    const onAppendFiles = vi.fn();
    render(<CreatorStudioMobileFlow {...(baseProps as any)} selectedMediaCount={1} onAppendFiles={onAppendFiles} />);
    const file = new File(["second"], "second.mp4", { type: "video/mp4" });
    fireEvent.change(screen.getByLabelText("Add carousel slides"), { target: { files: [file] } });
    expect(onAppendFiles).toHaveBeenCalledWith([file]);
  });

  it("allows image and video files when the selected format is Reel", () => {
    render(<CreatorStudioMobileFlow {...(baseProps as any)} contentType="reel" accept="video/*" />);
    expect((screen.getByLabelText("Add carousel slides") as HTMLInputElement).accept).toContain("image/*");
    expect((screen.getByLabelText("Add carousel slides") as HTMLInputElement).accept).toContain("video/*");
  });

  it("keeps creators in Media selection after choosing a content format", () => {
    render(<CreatorStudioMobileFlow {...(baseProps as any)} />);
    fireEvent.click(screen.getByRole("button", { name: /Post/ }));
    expect(screen.getByText(/Select media/)).toBeTruthy();
    expect(screen.queryByText(/Edit media/)).toBeNull();
  });

  it("dispatches Save Draft and Publish from the mobile footer", () => {
    const onSaveDraft = vi.fn();
    const onPublish = vi.fn();
    render(<CreatorStudioMobileFlow {...(baseProps as any)} onSaveDraft={onSaveDraft} onPublish={onPublish} />);

    fireEvent.click(screen.getByRole("button", { name: /Continue to edit/ }));
    fireEvent.click(screen.getByRole("button", { name: /Review post/ }));
    fireEvent.click(screen.getByRole("button", { name: /Save draft/ }));
    expect(onSaveDraft).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("checkbox", { name: /I own this content or have permission to publish it/i }));
    fireEvent.click(screen.getByRole("button", { name: /Publish post/ }));
    expect(onPublish).toHaveBeenCalledOnce();
  });


  it("renders a full-format media preview and a fixed action dock without requiring caption focus", () => {
    const { container } = render(<CreatorStudioMobileFlow {...(baseProps as any)} contentType="reel" frameRatio="9:16" />);
    fireEvent.click(screen.getByRole("button", { name: /Continue to edit/ }));
    fireEvent.click(screen.getByRole("button", { name: /Review post/ }));
    const preview = container.querySelector(".nx-publish-preview-media") as HTMLElement;
    expect(preview).toBeTruthy();
    expect(preview.style.aspectRatio).toBe("9 / 16");
    expect(screen.getByAltText("Full post preview")).toBeTruthy();
    const dock = screen.getByTestId("creator-forge-action-dock");
    expect(dock).toBeTruthy();
    expect(dock.querySelector(".nx-dock-actions")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Save draft/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Publish post/ })).toBeTruthy();
    const styles = container.querySelector("style")?.textContent ?? "";
    expect(styles).toContain("position:fixed;left:0;right:0;bottom:0;z-index:70");
    expect(styles).toContain("scroll-snap-type:x mandatory");
    expect(styles).toContain("object-fit:cover");
  });

  it("inherits the Stage 02 cover crop and renders a swipeable review deck with destination previews", () => {
    const mediaFiles = [
      new File(["cover"], "cover.jpg", { type: "image/jpeg" }),
      new File(["slide"], "slide.jpg", { type: "image/jpeg" }),
    ];
    const { container } = render(<CreatorStudioMobileFlow {...(baseProps as any)} mediaFiles={mediaFiles} selectedMediaCount={2} frameRatio="1:1" slideFrameRatios={["4:5", "16:9"]} slideFocalPoints={[{ x: 50, y: 50 }, { x: 42, y: 63 }]} slideZooms={[1.2, 1.5]} />);
    fireEvent.click(screen.getByRole("button", { name: /Continue to edit/ }));
    fireEvent.click(screen.getByRole("button", { name: /Review post/ }));
    const viewport = screen.getByTestId("review-deck-viewport");
    expect(viewport.style.aspectRatio).toBe("4 / 5");
    expect(screen.getAllByTestId("review-deck-slide")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Select review slide 2" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Go to slide 1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Go to slide 2" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Feed" }));
    expect(viewport.style.aspectRatio).toBe("4 / 5");
    fireEvent.click(screen.getByRole("button", { name: "Reel" }));
    expect(viewport.style.aspectRatio).toBe("9 / 16");
    expect(container.querySelector(".nx-review-surface-switch")).toBeTruthy();
  });

  it("marks a one-word caption valid in pre-flight diagnostics", () => {
    const { rerender } = render(<CreatorStudioMobileFlow {...(baseProps as any)} caption="" />);
    fireEvent.click(screen.getByRole("button", { name: /Continue to edit/ }));
    fireEvent.click(screen.getByRole("button", { name: /Review post/ }));
    expect(screen.getByRole("button", { name: "○ Caption" })).toBeTruthy();
    rerender(<CreatorStudioMobileFlow {...(baseProps as any)} caption="Ready" />);
    expect(screen.getByRole("button", { name: "✓ Caption" })).toBeTruthy();
  });

  it("shows production-backed destinations and explicit unavailable delivery controls", () => {
    const { container } = render(<CreatorStudioMobileFlow {...(baseProps as any)} caption="A useful creator caption" />);
    fireEvent.click(screen.getByRole("button", { name: /Continue to edit/ }));
    fireEvent.click(screen.getByRole("button", { name: /Review post/ }));
    expect(screen.getByText(/Feed · profile post/)).toBeTruthy();
    expect(screen.getByText(/Reels · format dependent/)).toBeTruthy();
    expect(screen.getByText("Academic Hub")).toBeTruthy();
    expect(screen.getByText(/Broadcast Channel.*not connected/i)).toBeTruthy();
    expect(screen.getByText(/Scheduling requires Pro or Studio/i)).toBeTruthy();
    expect(screen.getByText(/Creator rights confirmation/i)).toBeTruthy();
    expect(screen.getByText(/Hook score/i)).toBeTruthy();
    expect(container.querySelectorAll(".nx-publish-preview .nx-bracket")).toHaveLength(4);
  });

  it("requires the creator rights confirmation before dispatching Publish Post", () => {
    const onPublish = vi.fn();
    render(<CreatorStudioMobileFlow {...(baseProps as any)} caption="A useful creator caption" onPublish={onPublish} />);
    fireEvent.click(screen.getByRole("button", { name: /Continue to edit/ }));
    fireEvent.click(screen.getByRole("button", { name: /Review post/ }));
    const publish = screen.getByRole("button", { name: /Publish post/ });
    expect(publish).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: /I own this content or have permission to publish it/i }));
    expect(publish).toBeEnabled();
    fireEvent.click(publish);
    expect(onPublish).toHaveBeenCalledOnce();
  });

  it("keeps draft and publish actions visible in the fixed dock with a version badge", () => {
    const { container } = render(<CreatorStudioMobileFlow {...(baseProps as any)} caption="A useful creator caption" />);
    fireEvent.click(screen.getByRole("button", { name: /Continue to edit/ }));
    fireEvent.click(screen.getByRole("button", { name: /Review post/ }));
    const footer = container.querySelector("footer");
    expect(footer).toBeTruthy();
    expect(footer?.querySelector('button[aria-label="Previous stage"]')).toBeTruthy();
    expect(screen.getByRole("button", { name: /Save draft/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Publish post/ })).toBeTruthy();
    expect(footer?.textContent).toContain("DRAFT V1");
  });

  it("shows the live upload percentage while a publish is in progress", () => {
    render(<CreatorStudioMobileFlow {...(baseProps as any)} uploadProgress={47} uploadStatus="Uploading media..." />);
    expect(screen.getAllByText("47%").length).toBeGreaterThan(0);
    expect(screen.getByRole("progressbar", { name: "Publishing progress" })).toHaveAttribute("aria-valuenow", "47");
  });

  it("keeps the Matrix-to-Lens action disabled until content is selected", () => {
    render(<CreatorStudioMobileFlow {...(baseProps as any)} selectedMediaCount={0} media={undefined} />);
    expect(screen.getByRole("button", { name: /Continue to edit/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Select content for Lens/ })).toBeTruthy();
  });

  it("places previous and forward navigation controls in the bottom footer", () => {
    render(<CreatorStudioMobileFlow {...(baseProps as any)} />);
    expect(screen.getByRole("button", { name: /Continue to edit/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Continue to edit/ }));
    expect(screen.getByRole("button", { name: "Previous stage" })).toBeTruthy();
  });

  it("allows one collaborator on the Free tier and rejects a second", () => {
    const onCollaboratorsChange = vi.fn();
    function Harness() {
      const [selectedCollaboratorIds, setSelectedCollaboratorIds] = useState<string[]>([]);
      return <CreatorStudioMobileFlow {...(baseProps as any)} selectedCollaboratorIds={selectedCollaboratorIds} onCollaboratorsChange={(ids: string[]) => { onCollaboratorsChange(ids); setSelectedCollaboratorIds(ids); }} />;
    }
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: /Continue to edit|Review post/ }));
    fireEvent.click(screen.getByRole("button", { name: /Review post/ }));
    fireEvent.click(screen.getByText("＋ Collaborators"));
    fireEvent.click(screen.getByRole("button", { name: "Add test collaborator" }));
    expect(onCollaboratorsChange).toHaveBeenCalledWith(["collaborator-1"]);
    onCollaboratorsChange.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Add test collaborator" }));
    expect(onCollaboratorsChange).not.toHaveBeenCalled();
  });

  it("keeps launch intake scrollable and gives Lens and Publish controls usable mobile space", () => {
    const { container } = render(<CreatorStudioMobileFlow {...(baseProps as any)} />);
    const styles = container.querySelector("style")?.textContent ?? "";
    expect(container.querySelector("main")?.className).toContain("overflow-hidden");
    expect(styles).toContain("@media(max-height:620px)");
    expect(styles).toContain(".nx-forge main>section{min-height:0;overflow:hidden}");
    expect(container.querySelector(".nx-stage-one-preview")).toBeTruthy();
    expect(styles).toContain("height:clamp(180px,30dvh,280px)");
    expect(styles).toContain("max-height:40dvh;overflow-y:auto");
    expect(container.querySelector("[data-testid=\"stage-one-format-rail\"]")).toBeTruthy();
  });

  it("offers Keep as Deck and routes motion clips to Reel extraction", () => {
    const onExtractReel = vi.fn();
    const mediaFiles = [
      new File(["photo"], "photo.jpg", { type: "image/jpeg" }),
      new File(["clip"], "clip.mp4", { type: "video/mp4" }),
      new File(["clip2"], "clip2.mp4", { type: "video/mp4" }),
    ];
    render(<CreatorStudioMobileFlow {...(baseProps as any)} mediaFiles={mediaFiles} selectedMediaCount={3} onExtractReel={onExtractReel} />);
    expect(screen.getByRole("button", { name: "Keep as Deck" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Extract Reel · 2 motion/ }));
    expect(onExtractReel).toHaveBeenCalledOnce();
  });

  it("enforces the Free six-slot intake cap when appending", () => {
    const onAppendFiles = vi.fn();
    const mediaFiles = Array.from({ length: 5 }, (_, index) => new File([String(index)], `photo-${index}.jpg`, { type: "image/jpeg" }));
    render(<CreatorStudioMobileFlow {...(baseProps as any)} mediaFiles={mediaFiles} selectedMediaCount={5} onAppendFiles={onAppendFiles} />);
    const first = new File(["first"], "first.jpg", { type: "image/jpeg" });
    const second = new File(["second"], "second.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("Add carousel slides"), { target: { files: [first, second] } });
    expect(onAppendFiles).toHaveBeenCalledWith([first]);
    expect(screen.getByRole("status").textContent).toMatch(/FREE decks allow 6 items/);
  });
  it("uses a compact format capsule rail and prioritizes the full-bleed media intake", () => {
    const { container } = render(<CreatorStudioMobileFlow {...(baseProps as any)} drafts={[{ id: "1", caption: "A very long draft title that should never force horizontal overflow" }, { id: "2", caption: "Second draft" }]} />);
    expect(screen.getByTestId("stage-one-format-rail")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /Reel|Video|Post|Story|Live|Edits|Channel|Ad/ }).length).toBeGreaterThanOrEqual(8);
    expect(screen.getByTestId("stage-one-storage-telemetry")).toBeTruthy();
    expect(container.querySelector(".nx-stage-one-storage-card")).toBeNull();
    expect(container.querySelector(".nx-stage-one-preview img")?.className).toContain("object-cover");
    expect(screen.getByRole("button", { name: "Cam" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Vault/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Multi" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "+ Draft" })).toBeTruthy();
    expect(container.querySelectorAll(".nx-stage-one-draft-chip")).toHaveLength(2);
    expect(container.querySelector(".nx-stage-one-draft-chip")?.className).toContain("nx-stage-one-draft-chip");
    expect(container.querySelector("style")?.textContent).toContain("max-width:132px");
  });


  it("keeps a compact review preview pinned above independently scrollable publish options", () => {
    const { container } = render(<CreatorStudioMobileFlow {...(baseProps as any)} caption="A useful creator caption" />);
    fireEvent.click(screen.getByRole("button", { name: /Continue to edit/ }));
    fireEvent.click(screen.getByRole("button", { name: /Review post/ }));
    const pinned = screen.getByTestId("review-preview-fixed-header");
    const scrollArea = screen.getByTestId("review-details-scroll");
    expect(pinned.contains(screen.getByTestId("review-deck-viewport"))).toBe(true);
    expect(scrollArea.contains(screen.getByText("Caption", { selector: "label" }))).toBe(true);
    expect(scrollArea.contains(screen.getByText("Destination sync matrix"))).toBe(true);
    const styles = container.querySelector("style")?.textContent ?? "";
    expect(styles).toContain(".nx-publish-preview-fixed{flex:none");
    expect(styles).toContain(".nx-publish-details-scroll{min-height:0;flex:1;overflow-y:auto");
    expect(styles).toContain("max-height:20dvh!important");
  });


  it("shows a successful draft-save confirmation only as a temporary toast", () => {
    vi.useFakeTimers();
    render(<CreatorStudioMobileFlow {...(baseProps as any)} note="Draft saved securely to your account and cached on this device." />);
    expect(screen.getByRole("status").textContent).toContain("Draft saved securely");
    act(() => { vi.advanceTimersByTime(4000); });
    expect(screen.queryByRole("status")).toBeNull();
    vi.useRealTimers();
  });

  it("updates the review frame to each slide's edited aspect ratio without changing its crop", () => {
    const mediaFiles = [
      new File(["cover"], "cover.jpg", { type: "image/jpeg" }),
      new File(["slide"], "slide.jpg", { type: "image/jpeg" }),
    ];
    render(<CreatorStudioMobileFlow {...(baseProps as any)} mediaFiles={mediaFiles} selectedMediaCount={2} slideFrameRatios={["4:5", "16:9"]} slideFocalPoints={[{ x: 50, y: 50 }, { x: 42, y: 63 }]} slideZooms={[1.2, 1.5]} />);
    fireEvent.click(screen.getByRole("button", { name: /Continue to edit/ }));
    fireEvent.click(screen.getByRole("button", { name: /Review post/ }));
    const viewport = screen.getByTestId("review-deck-viewport");
    expect(viewport.style.aspectRatio).toBe("4 / 5");
    fireEvent.click(screen.getByRole("button", { name: "Select review slide 2" }));
    expect(viewport.style.aspectRatio).toBe("16 / 9");
    const slide = screen.getAllByTestId("review-deck-slide")[1].querySelector("img") as HTMLImageElement;
    expect(slide.style.objectPosition).toBe("42% 63%");
    expect(slide.style.transform).toBe("scale(1.5)");
  });

});
