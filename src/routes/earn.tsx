import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { CalendarClock, Copy, Trophy, Users, Wallet, RefreshCw, ArrowLeft, Megaphone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/nexora/ui";
import { useSession } from "@/lib/session";
import { supabase } from "@/integrations/supabase/client";
import { joinSponsoredPinCampaign } from "@/lib/promotion.functions";

export const Route = createFileRoute("/earn")({
  head: () => ({ meta: [{ title: "Earn with Sponsored Pins — NEXORA" }, { name: "description", content: "Join active Sponsored Pin campaigns and earn rewards for verified results." }] }),
  component: SponsoredPinEarnPage,
});

type LeaderboardRow = {
  rank: number;
  promoter_id: string;
  display_name: string;
  handle: string | null;
  verified_results: number;
  genuine_views: number;
  engagement: number;
  score: number;
  joined_at: string;
};

type Campaign = {
  campaign_id: string;
  owner_id: string;
  post_preview: { caption?: string; content_type?: string; thumbnail_url?: string | null; media_url?: string | null };
  pin_tier: "top6" | "top10" | "top20";
  gross_budget_minor: number;
  reward_pool_minor: number;
  participant_count: number;
  category: string;
  starts_at: string;
  ends_at: string;
};

const firstPlaceWeight = { top6: 30, top10: 20, top20: 18 } as const;
const tierLabel = { top6: "Top 6", top10: "Top 10", top20: "Top 20" } as const;
const money = (minor: number) => `KES ${(Number(minor) / 100).toLocaleString("en-KE", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

function SponsoredPinEarnPage() {
  const { user, ready } = useSession();
  const joinCampaign = useServerFn(joinSponsoredPinCampaign);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [sort, setSort] = useState<"highest_pool" | "ending_soon" | "least_competition">("highest_pool");
  const [category, setCategory] = useState("all");
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState<string | null>(null);
  const [shareLinks, setShareLinks] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [leaderboards, setLeaderboards] = useState<Record<string, LeaderboardRow[]>>({});
  const [leaderboardOpen, setLeaderboardOpen] = useState<Record<string, boolean>>({});
  const [leaderboardLoading, setLeaderboardLoading] = useState<string | null>(null);
  const [leaderboardErrors, setLeaderboardErrors] = useState<Record<string, string>>({});

  const loadCampaigns = useCallback(async () => {
    setLoading(true);
    const { data, error: queryError } = await (supabase as any).rpc("get_open_sponsored_pin_campaigns", {
      p_sort: sort,
      p_category: category === "all" ? null : category,
      p_limit: 30,
      p_offset: 0,
    });
    if (queryError) {
      setError(queryError.message);
      setCampaigns([]);
    } else {
      setError("");
      setCampaigns((data ?? []) as Campaign[]);
    }
    setLoading(false);
  }, [sort, category]);

  useEffect(() => {
    if (ready) void loadCampaigns();
  }, [ready, loadCampaigns]);

  const categories = useMemo(() => [
    "all",
    ...Array.from(new Set(campaigns.map((campaign) => campaign.category).filter((value) => value && value !== "all"))),
  ], [campaigns]);

  const loadLeaderboard = async (campaignId: string) => {
    setLeaderboardLoading(campaignId);
    setLeaderboardErrors((current) => ({ ...current, [campaignId]: "" }));
    const { data, error: leaderboardError } = await (supabase as any).rpc(
      "get_sponsored_pin_leaderboard",
      { p_campaign_id: campaignId, p_limit: 20 },
    );
    if (leaderboardError) {
      setLeaderboardErrors((current) => ({ ...current, [campaignId]: leaderboardError.message }));
    } else {
      setLeaderboards((current) => ({ ...current, [campaignId]: (data ?? []) as LeaderboardRow[] }));
    }
    setLeaderboardLoading(null);
  };

  const join = async (campaignId: string) => {
    if (!user?.id || joining) return;
    setJoining(campaignId);
    try {
      const result = await joinCampaign({ data: { campaignId } });
      if (!result.success) throw new Error(result.error ?? "Could not join this campaign.");
      setShareLinks((current) => ({ ...current, [campaignId]: result.shareUrl }));
      toast.success(result.alreadyJoined ? "You’re already participating. A fresh tracking link is ready." : "You joined the Sponsored Pin campaign.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not join this campaign.");
    } finally {
      setJoining(null);
      await loadCampaigns();
    }
  };

  return (
    <main className="mx-auto w-full max-w-5xl space-y-5 px-4 py-5 pb-24">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link to="/promote-content" className="rounded-full border p-2" aria-label="Back to promotions"><ArrowLeft className="h-4 w-4" /></Link>
          <div>
            <p className="text-xs uppercase tracking-widest text-primary">Nexora rewards</p>
            <h1 className="text-2xl font-bold">Earn with Sponsored Pins</h1>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={() => void loadCampaigns()} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" />Refresh</Button>
      </div>

      <Panel className="space-y-2 border-primary/20">
        <div className="flex items-center gap-2"><Megaphone className="h-5 w-5 text-primary" /><p className="font-semibold">Promote creators. Earn real rewards.</p></div>
        <p className="text-sm text-muted-foreground">Join an open campaign, share your unique tracking link, and earn from verified results, genuine views and engagement. Joining alone does not earn a reward. Self-clicks and repeated activity are excluded.</p>
        <p className="text-xs text-muted-foreground">The campaign budget is split 10% to Nexora and 90% into the promoter reward pool. Rewards are finalized after the campaign closes and the fraud-review window ends.</p>
      </Panel>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm">
          <span className="text-muted-foreground">Sort campaigns</span>
          <select value={sort} onChange={(event) => setSort(event.target.value as typeof sort)} className="w-full rounded-xl border bg-background px-3 py-2.5">
            <option value="highest_pool">Highest reward pool</option>
            <option value="ending_soon">Ending soon</option>
            <option value="least_competition">Least competition</option>
          </select>
        </label>
        <label className="space-y-1 text-sm">
          <span className="text-muted-foreground">Category</span>
          <select value={category} onChange={(event) => setCategory(event.target.value)} className="w-full rounded-xl border bg-background px-3 py-2.5">
            {categories.map((value) => <option key={value} value={value}>{value === "all" ? "All categories" : value}</option>)}
          </select>
        </label>
      </div>

      {loading && <Panel className="py-10 text-center text-sm text-muted-foreground">Loading open campaigns…</Panel>}
      {!loading && error && <Panel className="space-y-2 py-8 text-center"><p className="font-semibold">Campaigns could not be loaded</p><p className="text-sm text-muted-foreground">{error}</p><Button onClick={() => void loadCampaigns()}>Try again</Button></Panel>}
      {!loading && !error && campaigns.length === 0 && <Panel className="space-y-3 py-10 text-center"><Trophy className="mx-auto h-8 w-8 text-muted-foreground" /><p className="font-semibold">No open Sponsored Pin campaigns right now</p><p className="text-sm text-muted-foreground">Check back soon, or create a Sponsored Pin campaign for other promoters to discover.</p><Button asChild><Link to="/promote-content">Create a campaign</Link></Button></Panel>}

      <div className="grid gap-4 md:grid-cols-2">
        {campaigns.map((campaign) => {
          const firstPlace = Math.floor(Number(campaign.reward_pool_minor) * firstPlaceWeight[campaign.pin_tier] / 100);
          const ownCampaign = user?.id === campaign.owner_id;
          const shareUrl = shareLinks[campaign.campaign_id];
          return (
            <Panel key={campaign.campaign_id} className="space-y-3 overflow-hidden">
              {campaign.post_preview?.thumbnail_url && <img src={campaign.post_preview.thumbnail_url} alt="" className="h-40 w-full rounded-xl object-cover" loading="lazy" />}
              <div className="flex items-start justify-between gap-2">
                <div><p className="text-xs uppercase tracking-wide text-primary">Sponsored Pin · {tierLabel[campaign.pin_tier]}</p><p className="mt-1 line-clamp-2 font-semibold">{campaign.post_preview?.caption || "Creator promotion campaign"}</p></div>
                <span className="rounded-full bg-primary/10 px-2 py-1 text-xs text-primary">{campaign.category || "All"}</span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-muted/40 p-3"><Wallet className="mb-1 h-4 w-4 text-primary" /><p className="text-[11px] text-muted-foreground">Promoter pool</p><p className="font-bold">{money(campaign.reward_pool_minor)}</p></div>
                <div className="rounded-xl bg-muted/40 p-3"><Trophy className="mb-1 h-4 w-4 text-primary" /><p className="text-[11px] text-muted-foreground">1st place at full field</p><p className="font-bold">{money(firstPlace)}</p></div>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1"><Users className="h-3.5 w-3.5" />{campaign.participant_count} joined</span>
                <span className="inline-flex items-center gap-1"><CalendarClock className="h-3.5 w-3.5" />Ends {new Date(campaign.ends_at).toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short" })}</span>
              </div>
              <div className="space-y-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full"
                  onClick={() => {
                    const opening = !leaderboardOpen[campaign.campaign_id];
                    setLeaderboardOpen((current) => ({ ...current, [campaign.campaign_id]: opening }));
                    if (opening && !leaderboards[campaign.campaign_id]) void loadLeaderboard(campaign.campaign_id);
                  }}
                >
                  <Trophy className="mr-2 h-4 w-4" />
                  {leaderboardOpen[campaign.campaign_id] ? "Hide leaderboard" : "View leaderboard"}
                </Button>
                {leaderboardOpen[campaign.campaign_id] && (
                  <div className="space-y-2 rounded-xl border p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold">Live campaign ranking</p>
                      <Button type="button" variant="ghost" size="sm" disabled={leaderboardLoading === campaign.campaign_id} onClick={() => void loadLeaderboard(campaign.campaign_id)}>
                        <RefreshCw className={`h-3.5 w-3.5 ${leaderboardLoading === campaign.campaign_id ? "animate-spin" : ""}`} />
                      </Button>
                    </div>
                    {leaderboardLoading === campaign.campaign_id && <p className="text-xs text-muted-foreground">Loading leaderboard…</p>}
                    {leaderboardErrors[campaign.campaign_id] && <p className="text-xs text-destructive">{leaderboardErrors[campaign.campaign_id]}</p>}
                    {!leaderboardLoading && !leaderboardErrors[campaign.campaign_id] && (leaderboards[campaign.campaign_id] ?? []).length === 0 && <p className="text-xs text-muted-foreground">No eligible promoters yet. A verified result is required to appear on the leaderboard.</p>}
                    {(leaderboards[campaign.campaign_id] ?? []).map((entry) => (
                      <div key={entry.promoter_id} className={`flex items-center justify-between gap-3 rounded-lg px-2 py-2 text-xs ${entry.promoter_id === user?.id ? "bg-primary/10" : "bg-muted/30"}`}>
                        <div className="min-w-0">
                          <p className="font-semibold">{entry.rank}. {entry.promoter_id === user?.id ? "You" : entry.display_name || "Nexora Creator"}</p>
                          <p className="text-muted-foreground">{entry.verified_results} results · {entry.genuine_views} views · {entry.engagement} engagements</p>
                        </div>
                        <p className="shrink-0 font-bold tabular-nums">{Number(entry.score).toFixed(2)} pts</p>
                      </div>
                    ))}
                    <p className="text-[10px] text-muted-foreground">Scores are normalized within this campaign: 40% verified results, 35% genuine views and 25% engagement. Final rewards follow settlement and review.</p>
                  </div>
                )}
              </div>
              {shareUrl ? (
                <div className="space-y-2 rounded-xl border border-primary/20 p-3">
                  <p className="text-xs font-semibold">Your unique promoter link</p>
                  <p className="break-all text-xs text-muted-foreground">{shareUrl}</p>
                  <Button size="sm" className="w-full" onClick={() => { void navigator.clipboard.writeText(shareUrl).then(() => toast.success("Promoter link copied.")); }}><Copy className="mr-2 h-4 w-4" />Copy link</Button>
                </div>
              ) : (
                <Button className="w-full" onClick={() => void join(campaign.campaign_id)} disabled={!user?.id || ownCampaign || joining === campaign.campaign_id}>
                  {joining === campaign.campaign_id ? "Joining…" : ownCampaign ? "You own this campaign" : user?.id ? "Join & get tracking link" : "Sign in to join"}
                </Button>
              )}
            </Panel>
          );
        })}
      </div>
      <p className="text-center text-xs text-muted-foreground">Rewards are subject to verified attribution, fraud checks and the campaign’s published rules.</p>
    </main>
  );
}
