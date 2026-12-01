import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Loader2, RefreshCw, Share2, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/nexora/ui";
import { useSession } from "@/lib/session";
import {
  getOpenSponsoredPinCampaigns,
  joinSponsoredPinCampaign,
  getSponsoredPinLeaderboard,
  getMySponsoredPinScoreHistory,
} from "@/lib/sponsored-pin.functions";

type ScoreHistoryRow = {
  score: number;
  verified_result_score: number;
  genuine_view_score: number;
  engagement_score: number;
  verified_results: number;
  genuine_views: number;
  engagements: number;
  achieved_at: string;
};

type LeaderboardRow = {
  rank: number;
  participant_id: string;
  promoter_id: string;
  score: number;
  verified_results: number;
  genuine_views: number;
  engagements: number;
  risk_review_pending: boolean;
};

type Campaign = {
  campaign_id: string;
  owner_id: string;
  post_preview: {
    caption?: string;
    content_type?: string;
    thumbnail_url?: string | null;
    media_url?: string | null;
  };
  pin_tier: string;
  gross_budget_minor: number;
  reward_pool_minor: number;
  participant_count: number;
  category: string;
  starts_at: string;
  ends_at: string;
};

const money = (minor: number) =>
  new Intl.NumberFormat("en-KE", { style: "currency", currency: "KES", maximumFractionDigits: 0 })
    .format(Number(minor || 0) / 100);

const tierLabel = (tier: string) =>
  ({ top6: "Top 6", top10: "Top 10", top20: "Top 20" } as Record<string, string>)[tier] ?? tier;

export const Route = createFileRoute("/sponsored-pins")({
  head: () => ({ meta: [{ title: "Sponsored Pins — NEXORA" }] }),
  component: SponsoredPinsPage,
});

function SponsoredPinsPage() {
  const { user, ready } = useSession();
  const loadCampaigns = useServerFn(getOpenSponsoredPinCampaigns);
  const joinCampaign = useServerFn(joinSponsoredPinCampaign);
  const loadLeaderboard = useServerFn(getSponsoredPinLeaderboard);
  const loadMyScoreHistory = useServerFn(getMySponsoredPinScoreHistory);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [sort, setSort] = useState<"highest_pool" | "ending_soon" | "least_competition">("highest_pool");
  const [loading, setLoading] = useState(false);
  const [joining, setJoining] = useState<string | null>(null);
  const [sharePath, setSharePath] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [leaderboardCampaign, setLeaderboardCampaign] = useState<string | null>(null);
  const [leaderboards, setLeaderboards] = useState<Record<string, LeaderboardRow[]>>({});
  const [leaderboardLoading, setLeaderboardLoading] = useState<string | null>(null);
  const [leaderboardError, setLeaderboardError] = useState("");
  const [scoreHistory, setScoreHistory] = useState<Record<string, ScoreHistoryRow[]>>({});
  const [scoreHistoryLoading, setScoreHistoryLoading] = useState<string | null>(null);
  const [scoreHistoryError, setScoreHistoryError] = useState("");

  const load = async () => {
    if (!user?.id) return;
    setLoading(true);
    setError("");
    try {
      const rows = await loadCampaigns({ data: { sort, limit: 30, offset: 0 } });
      setCampaigns((rows ?? []) as Campaign[]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load Sponsored Pins.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (ready && user?.id) void load();
  }, [ready, user?.id, sort]);

  const campaignCount = useMemo(() => campaigns.length, [campaigns]);

  const join = async (campaignId: string) => {
    setJoining(campaignId);
    setNotice("");
    setError("");
    setSharePath(null);
    try {
      const result = await joinCampaign({ data: { campaignId } });
      if (!result.success || !result.sharePath) {
        throw new Error(result.error ?? "Could not join this Sponsored Pin.");
      }
      setSharePath(`${window.location.origin}${result.sharePath}`);
      setNotice(result.alreadyJoined
        ? "Your promoter link has been refreshed."
        : "You joined successfully. Share your link to start earning eligible results.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not join this Sponsored Pin.");
    } finally {
      setJoining(null);
    }
  };

  const copyLink = async () => {
    if (!sharePath) return;
    try {
      await navigator.clipboard.writeText(sharePath);
      setNotice("Promoter link copied.");
    } catch {
      setError("Could not copy automatically. Select and copy the link below.");
    }
  };

  const toggleLeaderboard = async (campaignId: string) => {
    if (leaderboardCampaign === campaignId) {
      setLeaderboardCampaign(null);
      setLeaderboardError("");
      return;
    }
    setLeaderboardCampaign(campaignId);
    setLeaderboardError("");
    setLeaderboardLoading(campaignId);
    try {
      const rows = await loadLeaderboard({ data: { campaignId, limit: 20 } });
      setLeaderboards((current) => ({ ...current, [campaignId]: (rows ?? []) as LeaderboardRow[] }));
    } catch (cause) {
      setLeaderboardError(cause instanceof Error ? cause.message : "Could not load the leaderboard.");
    } finally {
      setLeaderboardLoading(null);
    }
  };

  const loadScoreHistory = async (campaignId: string) => {
    setScoreHistoryLoading(campaignId);
    setScoreHistoryError("");
    try {
      const rows = await loadMyScoreHistory({ data: { campaignId, limit: 20 } });
      setScoreHistory((current) => ({ ...current, [campaignId]: (rows ?? []) as ScoreHistoryRow[] }));
    } catch (cause) {
      setScoreHistoryError(cause instanceof Error ? cause.message : "Could not load your score history.");
    } finally {
      setScoreHistoryLoading(null);
    }
  };

  if (!ready) {
    return <main className="mx-auto max-w-5xl p-4"><Panel className="p-6 text-center">Loading Nexora…</Panel></main>;
  }

  if (!user?.id) {
    return <main className="mx-auto flex min-h-[55vh] max-w-xl items-center justify-center p-4"><Panel className="w-full space-y-3 p-6 text-center"><Trophy className="mx-auto h-8 w-8 text-primary" /><h1 className="text-xl font-bold">Sponsored Pins</h1><p className="text-sm text-muted-foreground">Sign in to explore campaigns and join as a promoter.</p><Button asChild className="w-full"><Link to="/auth">Sign in</Link></Button></Panel></main>;
  }

  return (
    <main className="mx-auto max-w-5xl space-y-5 p-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Sponsored Pins</h1>
          <p className="text-sm text-muted-foreground">Promote creator posts and compete for the reward pool.</p>
        </div>
        <Button variant="outline" onClick={() => void load()} disabled={loading}>
          {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
          Refresh
        </Button>
      </header>

      <div className="flex flex-wrap gap-2">
        {([
          ["highest_pool", "Highest reward pool"],
          ["ending_soon", "Ending soon"],
          ["least_competition", "Least competition"],
        ] as const).map(([value, label]) => (
          <Button key={value} size="sm" variant={sort === value ? "default" : "outline"} onClick={() => setSort(value)}>
            {label}
          </Button>
        ))}
      </div>

      {notice && <Panel className="border border-emerald-500/30 p-3 text-sm text-emerald-700">{notice}</Panel>}
      {error && <Panel className="border border-destructive/30 p-3 text-sm text-destructive">{error}</Panel>}

      {sharePath && (
        <Panel className="space-y-3 p-4">
          <div className="flex items-center gap-2 font-semibold"><Share2 className="h-4 w-4" />Your promoter link</div>
          <div className="break-all rounded-md bg-muted p-3 text-sm">{sharePath}</div>
          <Button onClick={() => void copyLink()}><Copy className="mr-2 h-4 w-4" />Copy link</Button>
        </Panel>
      )}

      {loading && campaigns.length === 0 ? (
        <Panel className="p-8 text-center"><Loader2 className="mx-auto h-6 w-6 animate-spin" /><p className="mt-2 text-sm text-muted-foreground">Finding open campaigns…</p></Panel>
      ) : campaignCount === 0 ? (
        <Panel className="p-8 text-center"><Trophy className="mx-auto h-8 w-8 text-muted-foreground" /><h2 className="mt-2 font-semibold">No open Sponsored Pins yet</h2><p className="mt-1 text-sm text-muted-foreground">New campaigns will appear here when creators launch them.</p></Panel>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {campaigns.map((campaign) => (
            <Panel key={campaign.campaign_id} className="overflow-hidden p-0">
              {campaign.post_preview?.thumbnail_url && (
                <img src={campaign.post_preview.thumbnail_url} alt="Promoted creator post" className="aspect-video w-full object-cover" loading="lazy" />
              )}
              <div className="space-y-3 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold">{tierLabel(campaign.pin_tier)}</span>
                  <span className="text-xs text-muted-foreground">{campaign.participant_count} promoters</span>
                </div>
                <p className="line-clamp-3 text-sm">{campaign.post_preview?.caption || "Creator promotion"}</p>
                <div className="grid grid-cols-2 gap-3">
                  <div><p className="text-xs text-muted-foreground">Reward pool</p><p className="text-lg font-bold">{money(campaign.reward_pool_minor)}</p></div>
                  <div><p className="text-xs text-muted-foreground">Campaign budget</p><p className="text-lg font-semibold">{money(campaign.gross_budget_minor)}</p></div>
                </div>
                <p className="text-xs text-muted-foreground">Ends {new Date(campaign.ends_at).toLocaleString()}</p>
                <Button variant="outline" className="w-full" onClick={() => void toggleLeaderboard(campaign.campaign_id)}>
                  <Trophy className="mr-2 h-4 w-4" />
                  {leaderboardCampaign === campaign.campaign_id ? "Hide leaderboard" : "View leaderboard"}
                </Button>
                {leaderboardCampaign === campaign.campaign_id && (
                  <div className="space-y-2 rounded-xl border bg-muted/30 p-3">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-semibold">Campaign leaderboard</p>
                      <span className="text-[11px] text-muted-foreground">Provisional score</span>
                    </div>
                    {leaderboardLoading === campaign.campaign_id ? (
                      <p className="text-xs text-muted-foreground">Calculating verified results…</p>
                    ) : leaderboardError ? (
                      <p className="text-xs text-destructive">{leaderboardError}</p>
                    ) : (leaderboards[campaign.campaign_id] ?? []).length === 0 ? (
                      <p className="text-xs text-muted-foreground">No eligible promoter results yet.</p>
                    ) : (
                      <div className="space-y-2">
                        {(leaderboards[campaign.campaign_id] ?? []).map((row) => (
                          <div key={row.participant_id} className="flex items-center justify-between gap-3 text-xs">
                            <div className="min-w-0">
                              <p className="font-semibold">#{row.rank} · Promoter {row.promoter_id.slice(0, 6)}</p>
                              <p className="text-muted-foreground">
                                {row.verified_results} results · {row.genuine_views} views · {row.engagements} engagements
                              </p>
                              {row.risk_review_pending && <p className="text-amber-600">Some activity is under manual review</p>}
                            </div>
                            <span className="shrink-0 font-bold tabular-nums">{Number(row.score).toFixed(2)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      className="w-full"
                      onClick={() => void loadScoreHistory(campaign.campaign_id)}
                      disabled={scoreHistoryLoading === campaign.campaign_id}
                    >
                      {scoreHistoryLoading === campaign.campaign_id ? <Loader2 className="mr-2 h-3 w-3 animate-spin" /> : <Trophy className="mr-2 h-3 w-3" />}
                      View my score history
                    </Button>
                    {scoreHistoryError && <p className="text-xs text-destructive">{scoreHistoryError}</p>}
                    {scoreHistory[campaign.campaign_id] && (
                      <div className="space-y-1 rounded-lg bg-background/70 p-2">
                        {scoreHistory[campaign.campaign_id].length === 0 ? (
                          <p className="text-xs text-muted-foreground">Join this campaign to build your score history.</p>
                        ) : scoreHistory[campaign.campaign_id].map((entry, index) => (
                          <div key={`${entry.achieved_at}-${index}`} className="flex justify-between gap-2 text-[11px]">
                            <span className="text-muted-foreground">{new Date(entry.achieved_at).toLocaleString()}</span>
                            <span className="font-semibold">{Number(entry.score).toFixed(2)} pts</span>
                          </div>
                        ))}
                      </div>
                    )}
                    <p className="text-[10px] text-muted-foreground">Scores use 40% verified results, 35% genuine views and 25% engagement. Final ranks follow the campaign’s fraud review.</p>
                  </div>
                )}
                <Button className="w-full" onClick={() => void join(campaign.campaign_id)} disabled={joining === campaign.campaign_id}>
                  {joining === campaign.campaign_id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Share2 className="mr-2 h-4 w-4" />}
                  Join and get promoter link
                </Button>
              </div>
            </Panel>
          ))}
        </div>
      )}
    </main>
  );
}
