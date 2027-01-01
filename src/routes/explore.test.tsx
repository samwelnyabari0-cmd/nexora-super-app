import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Explore } from "./explore";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  posts: [] as Record<string, any>[],
  places: [] as Record<string, any>[],
  navigate: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (_options: Record<string, unknown>) => ({ useSearch: () => ({ post: "" }) }),
  useNavigate: () => mocks.navigate,
  Link: ({ children, to, params, ...props }: any) => (
    <a href={String(to).replace("$userId", params?.userId ?? "")} {...props}>{children}</a>
  ),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: mocks.rpc },
}));

vi.mock("@/features/core/store", () => ({
  useApp: () => ({
    posts: mocks.posts,
    passport: { interests: ["technology"], name: "Test Viewer" },
  }),
}));

vi.mock("@/features/core/workspace", () => ({
  useWorkspace: () => ({ muted: [] }),
}));

vi.mock("@/features/core/data", () => ({ places: mocks.places }));

vi.mock("@/components/nexora/PostCard", () => ({
  PostCard: ({ post }: any) => <div data-testid="selected-post">{post.caption}</div>,
}));

vi.mock("@/components/nexora/ui", () => ({
  Avatar: ({ name }: any) => <span>{name}</span>,
  DemoBadge: () => null,
  EmptyState: ({ title, body }: any) => <div>{title} {body}</div>,
  PageHeader: ({ title }: any) => <h1>{title}</h1>,
}));

vi.mock("@/components/nexora/StrictMediaFeed", () => ({
  StrictMediaGrid: ({ contentType }: any) => <div data-testid={`media-${contentType}`} />,
}));

vi.mock("@/components/nexora/TechnologyVideoFeed", () => ({
  TechnologyVideoShelf: () => <div data-testid="technology-video-shelf" />,
}));
vi.mock("@/components/nexora/NewsStream", () => ({
  NewsStream: () => <div data-testid="news-stream" />,
}));
vi.mock("@/components/nexora/EducationDiscovery", () => ({
  EducationDiscovery: () => <div data-testid="education-discovery" />,
}));
vi.mock("@/components/nexora/ComedyVideoStream", () => ({
  ComedyVideoStream: () => <div data-testid="comedy-stream" />,
}));
vi.mock("@/components/nexora/SponsoredBoostFeed", () => ({
  SponsoredBoostFeed: () => <div data-testid="sponsored-feed" />,
}));
vi.mock("@/components/nexora/EntertainmentDiscovery", () => ({
  EntertainmentDiscovery: () => <div data-testid="entertainment-discovery" />,
}));
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: any) => <>{children}</>,
  DialogContent: ({ children }: any) => <div>{children}</div>,
  DialogTitle: ({ children }: any) => <div>{children}</div>,
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function account(id: string, display_name: string, handle: string) {
  return {
    id,
    display_name,
    handle,
    avatar_url: null,
    account_type: "creator",
    private_profile: false,
  };
}

function post(overrides: Record<string, any>) {
  return {
    id: "post-1",
    caption: "Technology launch",
    tags: ["technology", "nexora"],
    place: "Nairobi",
    kind: "post",
    audience: "public",
    creatorId: "creator-1",
    creatorName: "Trending Creator",
    creatorHandle: "trendingcreator",
    creatorAvatarUrl: null,
    createdAt: new Date().toISOString(),
    likes: 12,
    comments: [],
    shares: 2,
    reposts: 0,
    views: 120,
    thumbnailUrl: null,
    image: null,
    ...overrides,
  };
}

describe("Explore discovery and search", () => {
  it("does not render a second app brand or global notification header", async () => {
    render(<Explore />);
    expect(await screen.findByRole("heading", { name: "Explore" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "NEXORA" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Notifications" })).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Universal search" })).toBeInTheDocument();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.posts = [
      post({ id: "post-1", caption: "Technology launch" }),
      post({ id: "reel-1", caption: "Creator reel", kind: "short", tags: ["creator"] }),
    ];
    mocks.places.splice(0, mocks.places.length, { id: "place-1", name: "Nairobi", category: "City", distance: "nearby" });
    mocks.rpc.mockResolvedValue({
      data: [account("creator-1", "Creator One", "creatorone")],
      error: null,
    });
  });

  it("keeps account, post, trending topic, recommended creator and recommended post results intact", async () => {
    render(<Explore />);

    expect(await screen.findAllByText("Creator One")).toHaveLength(2);
    expect(screen.getAllByText("Trending Creator").length).toBeGreaterThan(0);
    expect(screen.getAllByText("#technology").length).toBeGreaterThan(0);
    expect(screen.getByText("Recommended for you")).toBeInTheDocument();
    expect(screen.getByText("Creator reel")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open post" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Posts" }));
    expect(screen.getByText("Posts · matched to your interests")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open post" })).toBeInTheDocument();
    expect(screen.getByTestId("explore-uploaded-post-card")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Creators" }));
    expect(screen.getAllByText("Creator One")).toHaveLength(2);

    fireEvent.click(screen.getByRole("button", { name: "Places" }));
    expect(screen.getByText("Nairobi")).toBeInTheDocument();
  });

  it("does not refetch discoverable accounts when switching existing Explore categories", async () => {
    render(<Explore />);
    expect(await screen.findAllByText("Creator One")).toHaveLength(2);
    const callsAfterInitialLoad = mocks.rpc.mock.calls.length;

    for (const category of ["For You", "Posts", "Creators", "Places", "Reels", "Videos", "Entertainment", "Comedy", "Education", "News", "Collabs"]) {
      fireEvent.click(screen.getByRole("button", { name: category }));
      expect(screen.getByRole("button", { name: category })).toHaveAttribute("aria-pressed", "true");
    }

    expect(mocks.rpc).toHaveBeenCalledTimes(callsAfterInitialLoad);
    fireEvent.click(screen.getByRole("button", { name: "Reels" }));
    expect(screen.getByTestId("media-reel")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Videos" }));
    expect(screen.getByTestId("media-video")).toBeInTheDocument();
  });

  it("does not let a slower earlier search replace the latest account results", async () => {
    const older = deferred<{ data: ReturnType<typeof account>[]; error: null }>();
    const newer = deferred<{ data: ReturnType<typeof account>[]; error: null }>();
    mocks.rpc.mockImplementation((_name: string, args: { p_query: string | null }) => {
      if (args.p_query === "alpha") return older.promise;
      if (args.p_query === "beta") return newer.promise;
      return Promise.resolve({ data: [account("initial", "Initial Creator", "initial")], error: null });
    });

    render(<Explore />);
    expect(await screen.findAllByText("Initial Creator")).toHaveLength(2);
    const input = screen.getByRole("textbox", { name: "Universal search" });

    fireEvent.change(input, { target: { value: "alpha" } });
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith("get_discoverable_profiles", { p_query: "alpha", p_limit: 60 }));
    fireEvent.change(input, { target: { value: "beta" } });
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith("get_discoverable_profiles", { p_query: "beta", p_limit: 60 }));

    await act(async () => newer.resolve({ data: [account("beta", "Beta Creator", "betacreator")], error: null }));
    expect(await screen.findAllByText("Beta Creator")).toHaveLength(2);
    await act(async () => older.resolve({ data: [account("alpha", "Alpha Creator", "alphacreator")], error: null }));

    expect(screen.getAllByText("Beta Creator")).toHaveLength(2);
    expect(screen.queryByText("Alpha Creator")).not.toBeInTheDocument();
  });

  it("invalidates a pending search immediately when the search is cleared", async () => {
    const pending = deferred<{ data: ReturnType<typeof account>[]; error: null }>();
    mocks.rpc.mockImplementation((_name: string, args: { p_query: string | null }) => {
      if (args.p_query === "pending") return pending.promise;
      if (args.p_query === null) return Promise.resolve({ data: [account("cleared", "Default Creators", "defaultcreators")], error: null });
      return Promise.resolve({ data: [], error: null });
    });

    render(<Explore />);
    const input = screen.getByRole("textbox", { name: "Universal search" });
    fireEvent.change(input, { target: { value: "pending" } });
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith("get_discoverable_profiles", { p_query: "pending", p_limit: 60 }));

    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(input).toHaveValue("");
    expect(await screen.findAllByText("Default Creators")).toHaveLength(2);

    await act(async () => pending.resolve({ data: [account("stale", "Stale Pending Creator", "stalepending")], error: null }));
    expect(screen.getAllByText("Default Creators")).toHaveLength(2);
    expect(screen.queryByText("Stale Pending Creator")).not.toBeInTheDocument();
  });

  it("clears loading after a Supabase discovery error", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.rpc.mockResolvedValue({ data: null, error: { message: "temporary discovery failure" } });

    render(<Explore />);

    expect(await screen.findByText("No people found.")).toBeInTheDocument();
    expect(screen.queryByText("Finding NEXORA accounts…")).not.toBeInTheDocument();
    errorSpy.mockRestore();
  });

  it("shows a settled empty state when discovery succeeds without matches", async () => {
    mocks.rpc.mockResolvedValue({ data: [], error: null });

    render(<Explore />);

    expect(await screen.findByText("No people found.")).toBeInTheDocument();
    expect(screen.queryByText("Finding NEXORA accounts…")).not.toBeInTheDocument();
  });

  it("clears loading when the discovery request rejects", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.rpc.mockRejectedValue(new Error("network unavailable"));

    render(<Explore />);

    expect(await screen.findByText("No people found.")).toBeInTheDocument();
    expect(screen.queryByText("Finding NEXORA accounts…")).not.toBeInTheDocument();
    errorSpy.mockRestore();
  });

  it("does not display private profiles returned by the legacy discovery RPC", async () => {
    mocks.rpc.mockResolvedValue({
      data: [
        account("public-creator", "Public Creator", "publiccreator"),
        { ...account("private-creator", "Private Creator", "privatecreator"), private_profile: true },
      ],
      error: null,
    });

    render(<Explore />);

    expect(await screen.findAllByText("Public Creator")).toHaveLength(2);
    expect(screen.queryByText("Private Creator")).not.toBeInTheDocument();
  });

});
