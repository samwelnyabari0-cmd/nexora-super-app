import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, BriefcaseBusiness, Loader2, Search, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { getMyMarketplaceBrand } from "@/lib/creator-marketplace.functions";
import { applyToMarketplaceCampaign, listPublicMarketplaceCampaigns } from "@/lib/creator-marketplace-opportunities.functions";

export const Route = createFileRoute("/creator-marketplace/campaigns")({
  head: () => ({ meta: [{ title: "Campaign opportunities — NEXORA" }] }),
  component: MarketplaceCampaignDiscovery,
});

type Campaign = {
  id: string; title: string; description: string; objective: string | null;
  budget_min: number; budget_max: number; currency: string; application_deadline: string | null;
  topic_tags: string[]; deliverables: string[]; requirements: string; creator_marketplace_brands?: { brand_name?: string; logo_url?: string | null } | null;
};

function MarketplaceCampaignDiscovery() {
  const loadBrand = useServerFn(getMyMarketplaceBrand);
  const loadCampaigns = useServerFn(listPublicMarketplaceCampaigns);
  const apply = useServerFn(applyToMarketplaceCampaign);
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(false);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [search, setSearch] = useState("");
  const [searching, setSearching] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [proposal, setProposal] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const state = await loadBrand();
      setEnabled(state.featureEnabled);
      if (state.featureEnabled) {
        const result = await loadCampaigns({ data: { search } });
        setCampaigns(result.campaigns);
      } else setCampaigns([]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load campaigns.");
    } finally { setLoading(false); }
  }, [loadBrand, loadCampaigns, search]);

  useEffect(() => { void load(); }, [load]);

  async function searchCampaigns() {
    setSearching(true);
    try {
      const result = await loadCampaigns({ data: { search } });
      setCampaigns(result.campaigns);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Search failed.");
    } finally { setSearching(false); }
  }

  async function submitApplication(campaignId: string) {
    if (proposal.trim().length < 10) return toast.error("Write at least 10 characters about why you fit this campaign.");
    setSubmitting(true);
    try {
      await apply({ data: { campaignId, proposal, currency: "KES", proposedRate: null } });
      toast.success("Your application was submitted.");
      setSelectedId(null);
      setProposal("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not submit application.");
    } finally { setSubmitting(false); }
  }

  return <main className="mx-auto w-full max-w-2xl space-y-4 px-3 pb-24 pt-4 sm:px-5">
    <header className="flex items-center gap-3 border-b pb-3">
      <Link to="/creator-marketplace" aria-label="Back to Marketplace setup" className="rounded-full p-2 hover:bg-muted"><ArrowLeft className="h-5 w-5" /></Link>
      <div className="min-w-0 flex-1"><h1 className="text-base font-semibold">Campaign opportunities</h1><p className="text-[11px] text-muted-foreground">Public briefs from approved Nexora brands</p></div>
      <Link to="/creator-marketplace/inbox" className="text-xs text-primary">My inbox</Link>
    </header>
    {!loading && !enabled ? <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-4 text-sm"><BriefcaseBusiness className="mb-2 h-5 w-5 text-amber-300" /><p className="font-semibold">Marketplace is not open yet</p><p className="mt-1 text-xs text-muted-foreground">Campaign discovery and applications will become available after Nexora enables Creator Marketplace.</p></div> : <>
      <div className="flex gap-2"><Input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search campaign titles" aria-label="Search campaign titles" /><Button type="button" onClick={() => void searchCampaigns()} disabled={searching}>{searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}</Button></div>
      {loading ? <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading public briefs…</div> :
        campaigns.length === 0 ? <div className="rounded-xl border p-5 text-center text-sm text-muted-foreground">No public campaign briefs are available right now.</div> :
        <div className="space-y-3">{campaigns.map(campaign => {
          const brand = campaign.creator_marketplace_brands;
          return <article key={campaign.id} className="space-y-3 rounded-xl border bg-card p-4">
            <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="text-[10px] font-semibold uppercase tracking-wide text-cyan-300">{brand?.brand_name || "Approved Nexora brand"}</p><h2 className="mt-1 text-base font-semibold">{campaign.title}</h2></div><span className="shrink-0 rounded-full bg-muted px-2 py-1 text-[10px]">{campaign.currency} {Number(campaign.budget_min).toLocaleString()}–{Number(campaign.budget_max).toLocaleString()}</span></div>
            <p className="whitespace-pre-wrap text-sm text-muted-foreground">{campaign.description}</p>
            {campaign.objective && <p className="text-xs"><strong>Objective:</strong> {campaign.objective}</p>}
            {campaign.deliverables?.length > 0 && <p className="text-xs"><strong>Deliverables:</strong> {campaign.deliverables.join(" · ")}</p>}
            {campaign.topic_tags?.length > 0 && <div className="flex flex-wrap gap-1">{campaign.topic_tags.map(tag => <span key={tag} className="rounded-full border px-2 py-1 text-[10px] text-muted-foreground">{tag}</span>)}</div>}
            {campaign.application_deadline && <p className="text-[11px] text-muted-foreground">Apply by {new Date(campaign.application_deadline).toLocaleDateString()}</p>}
            {selectedId === campaign.id ? <div className="space-y-2 border-t pt-3"><Textarea value={proposal} onChange={event => setProposal(event.target.value)} maxLength={3000} placeholder="Introduce yourself and explain how you would deliver this campaign…" /><div className="flex gap-2"><Button type="button" size="sm" disabled={submitting} onClick={() => void submitApplication(campaign.id)}>{submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}Submit application</Button><Button type="button" size="sm" variant="ghost" onClick={() => {setSelectedId(null);setProposal("");}}>Cancel</Button></div></div> :
              <Button type="button" size="sm" onClick={() => setSelectedId(campaign.id)}>Apply to campaign</Button>}
          </article>;
        })}</div>}
    </>}
  </main>;
}
