import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, Check, Clock3, Inbox, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getMyMarketplaceBrand } from "@/lib/creator-marketplace.functions";
import { listMyMarketplaceInbox, respondToMarketplaceInvitation } from "@/lib/creator-marketplace-opportunities.functions";

export const Route = createFileRoute("/creator-marketplace/inbox")({
  head: () => ({ meta: [{ title: "Creator Marketplace inbox — NEXORA" }] }),
  component: CreatorMarketplaceInbox,
});

type Invitation = {
  id: string; status: string; message: string; offer_amount: number | null; offer_currency: string;
  expires_at: string | null; created_at: string; brand: { brand_name: string } | null;
  campaign: { title: string } | null;
};
type Application = {
  id: string; status: string; proposal: string; proposed_rate: number | null; proposed_currency: string;
  brand_response: string | null; created_at: string; campaign: { title: string } | null;
};

function CreatorMarketplaceInbox() {
  const loadBrand = useServerFn(getMyMarketplaceBrand);
  const loadInbox = useServerFn(listMyMarketplaceInbox);
  const respond = useServerFn(respondToMarketplaceInvitation);
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(false);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const state = await loadBrand();
      setEnabled(state.featureEnabled);
      if (!state.featureEnabled) {
        setInvitations([]);
        setApplications([]);
      } else {
        const result = await loadInbox();
        setInvitations(result.invitations);
        setApplications(result.applications);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load your Marketplace inbox.");
    } finally { setLoading(false); }
  }, [loadBrand, loadInbox]);
  useEffect(() => { void refresh(); }, [refresh]);

  async function respondToInvitation(invitationId: string, decision: "accepted" | "declined") {
    setBusyId(invitationId);
    try {
      await respond({ data: { invitationId, decision } });
      toast.success(decision === "accepted" ? "Invitation accepted." : "Invitation declined.");
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update invitation.");
    } finally { setBusyId(null); }
  }

  return <main className="mx-auto w-full max-w-2xl space-y-4 px-3 pb-24 pt-4 sm:px-5">
    <header className="flex items-center gap-3 border-b pb-3">
      <Link to="/creator-marketplace" aria-label="Back to Marketplace setup" className="rounded-full p-2 hover:bg-muted"><ArrowLeft className="h-5 w-5" /></Link>
      <div className="min-w-0 flex-1"><h1 className="text-base font-semibold">Marketplace inbox</h1><p className="text-[11px] text-muted-foreground">Invitations and campaign application updates</p></div>
      <Link to="/creator-marketplace/campaigns" className="text-xs text-primary">Browse briefs</Link>
    </header>
    {!loading && !enabled ? <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-4 text-sm"><Inbox className="mb-2 h-5 w-5 text-amber-300" /><p className="font-semibold">Marketplace is not open yet</p><p className="mt-1 text-xs text-muted-foreground">Your invitations and application updates will appear here when Nexora enables Creator Marketplace.</p></div> : <>
      {loading ? <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading your inbox…</div> : <>
        <section className="space-y-3"><h2 className="text-sm font-semibold">Brand invitations</h2>
          {invitations.length === 0 ? <p className="rounded-xl border p-4 text-xs text-muted-foreground">No brand invitations yet.</p> : invitations.map(item => <article key={item.id} className="space-y-2 rounded-xl border bg-card p-4">
            <div className="flex items-start justify-between gap-2"><div><p className="text-sm font-semibold">{item.campaign?.title || "Campaign invitation"}</p><p className="text-xs text-muted-foreground">{item.brand?.brand_name || "Nexora brand"}</p></div><span className="rounded-full bg-muted px-2 py-1 text-[10px] capitalize">{item.status}</span></div>
            {item.message && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{item.message}</p>}
            {item.offer_amount !== null && <p className="text-xs font-semibold">Offer: {item.offer_currency} {Number(item.offer_amount).toLocaleString()}</p>}
            {item.expires_at && <p className="flex items-center gap-1 text-[10px] text-muted-foreground"><Clock3 className="h-3 w-3" /> Expires {new Date(item.expires_at).toLocaleString()}</p>}
            {item.status === "pending" && <div className="flex gap-2"><Button size="sm" disabled={busyId === item.id} onClick={() => void respondToInvitation(item.id,"accepted")}><Check className="mr-1 h-3.5 w-3.5" /> Accept</Button><Button size="sm" variant="outline" disabled={busyId === item.id} onClick={() => void respondToInvitation(item.id,"declined")}><X className="mr-1 h-3.5 w-3.5" /> Decline</Button></div>}
          </article>)}
        </section>
        <section className="space-y-3 border-t pt-4"><h2 className="text-sm font-semibold">Your applications</h2>
          {applications.length === 0 ? <p className="rounded-xl border p-4 text-xs text-muted-foreground">You have not applied to any public campaigns yet.</p> : applications.map(item => <article key={item.id} className="space-y-2 rounded-xl border bg-card p-4">
            <div className="flex items-start justify-between gap-2"><p className="text-sm font-semibold">{item.campaign?.title || "Campaign application"}</p><span className="rounded-full bg-muted px-2 py-1 text-[10px] capitalize">{item.status}</span></div>
            <p className="line-clamp-3 whitespace-pre-wrap text-xs text-muted-foreground">{item.proposal}</p>
            {item.brand_response && <div className="rounded-lg bg-muted/50 p-3"><p className="text-[10px] font-semibold uppercase text-muted-foreground">Brand response</p><p className="mt-1 text-sm">{item.brand_response}</p></div>}
            <p className="text-[10px] text-muted-foreground">Submitted {new Date(item.created_at).toLocaleDateString()}</p>
          </article>)}
        </section>
      </>}
    </>}
  </main>;
}
