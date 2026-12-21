import { fireEvent, render, screen } from "@testing-library/react";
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
  it("moves through Launch Matrix, Lens Canvas and Publish Deck", () => {
    render(<CreatorStudioMobileFlow {...(baseProps as any)} />);
    expect(screen.getByText(/Launch Matrix/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Open Lens Canvas|Open Publish Deck/ }));
    expect(screen.getAllByText(/Lens Canvas/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: /Open Lens Canvas|Open Publish Deck/ }));
    expect(screen.getByText(/Publish Deck/)).toBeTruthy();
  });

  it("opens the Studio tab when a multi-item composition is ready", () => {
    render(<CreatorStudioMobileFlow {...(baseProps as any)} advancedEditor={<div>Carousel composition controls</div>} />);
    fireEvent.click(screen.getByRole("button", { name: /Open Lens Canvas|Open Publish Deck/ }));
    expect(screen.getByText("Carousel composition controls")).toBeTruthy();
  });

  it("keeps creators in Launch Matrix after choosing a content format", () => {
    render(<CreatorStudioMobileFlow {...(baseProps as any)} />);
    fireEvent.click(screen.getByRole("button", { name: /Post/ }));
    expect(screen.getByText(/Launch Matrix/)).toBeTruthy();
    expect(screen.queryByText(/Lens Canvas/)).toBeNull();
  });

  it("allows one collaborator on the Free tier and rejects a second", () => {
    const onCollaboratorsChange = vi.fn();
    function Harness() {
      const [selectedCollaboratorIds, setSelectedCollaboratorIds] = useState<string[]>([]);
      return <CreatorStudioMobileFlow {...(baseProps as any)} selectedCollaboratorIds={selectedCollaboratorIds} onCollaboratorsChange={(ids: string[]) => { onCollaboratorsChange(ids); setSelectedCollaboratorIds(ids); }} />;
    }
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: /Open Lens Canvas|Open Publish Deck/ }));
    fireEvent.click(screen.getByRole("button", { name: /Open Lens Canvas|Open Publish Deck/ }));
    fireEvent.click(screen.getByText("＋ Collaborators"));
    fireEvent.click(screen.getByRole("button", { name: "Add test collaborator" }));
    expect(onCollaboratorsChange).toHaveBeenCalledWith(["collaborator-1"]);
    onCollaboratorsChange.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Add test collaborator" }));
    expect(onCollaboratorsChange).not.toHaveBeenCalled();
  });
});
