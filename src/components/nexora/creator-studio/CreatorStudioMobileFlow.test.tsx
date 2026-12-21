[stdout cut: the last 4000 of 4634 bytes]
alue: string) => void }) => (
    <textarea
      aria-label="Caption input"
      value={props.value}
      onChange={(event) => props.onChange(event.target.value)}
    />
  ),
}));
vi.mock("@/components/nexora/CollabInvitePicker", () => ({
  CollabInvitePicker: (props: { selectedIds: string[]; onChange: (ids: string[]) => void }) => (
    <button type="button" onClick={() => props.onChange([...props.selectedIds, "collaborator-1"])}>
      Add test collaborator
    </button>
  ),
}));

const baseProps = {
  userPlan: "free",
  media: "blob:test-image",
  mediaType: "image/png",
  frameRatio: "1:1",
  onFrameRatioChange: vi.fn(),
  zoom: 1,
  onZoomChange: vi.fn(),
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
    render(
      <CreatorStudioMobileFlow
        {...(baseProps as ComponentProps<typeof CreatorStudioMobileFlow>)}
      />,
    );
    expect(screen.getByText(/Launch Matrix/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Open Lens Canvas|Open Publish Deck/ }));
    expect(screen.getAllByText(/Lens Canvas/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: /Open Lens Canvas|Open Publish Deck/ }));
    expect(screen.getByText(/Publish Deck/)).toBeTruthy();
  });

  it("keeps the creator on Launch until media is selected", () => {
    render(
      <CreatorStudioMobileFlow
        {...(baseProps as ComponentProps<typeof CreatorStudioMobileFlow>)}
        media={undefined}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Post/i }));
    expect(screen.getByText(/Launch Matrix/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Open Lens Canvas/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /02 · Lens/ })).toBeDisabled();
  });

  it("allows one collaborator on the Free tier and rejects a second", () => {
    const onCollaboratorsChange = vi.fn();
    function Harness() {
      const [selectedCollaboratorIds, setSelectedCollaboratorIds] = useState<string[]>([]);
      return (
        <CreatorStudioMobileFlow
          {...(baseProps as ComponentProps<typeof CreatorStudioMobileFlow>)}
          selectedCollaboratorIds={selectedCollaboratorIds}
          onCollaboratorsChange={(ids: string[]) => {
            onCollaboratorsChange(ids);
            setSelectedCollaboratorIds(ids);
          }}
        />
      );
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