import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { BadgeCheck, BriefcaseBusiness, Loader2, Megaphone, ShieldCheck, Store, Users, UserPlus, Inbox } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  getMyMarketplaceBrand,
  listMyMarketplaceCampaigns,
  publishMarketplaceCampaign,
  saveMarketplaceBrandProfile,
  saveMarketplaceCampaignDraft,
} from "@/lib/creator-marketplace.functions";
import {
  listEligibleMarketplaceCreators,
  listMarketplaceApplicationsForMyBrand,
  reviewMarketplaceApplication,
  sendMarketplaceInvitation,
} from "@/lib/creator-marketplace-opportunities.functions";

type Campaign = {
  id: string;
  title: string;
  status: string;
  visibility: string;
  budget_min: number;
  budget_max: number;
  currency: string;
  application_deadline: string | null;
};

export function BrandMarketplace() {
  const loadBrand = useServerFn(getMyMarketplaceBrand);
  const loadCampaigns = useServerFn(listMyMarketplaceCampaigns);
  const saveBrand = useServerFn(saveMarketplaceBrandProfile);
  const saveDraft = useServerFn(saveMarketplaceCampaignDraft);
  const publish = useServerFn(publishMarketplaceCampaign);
  const loadCreators = useServerFn(listEligibleMarketplaceCreators);
  const loadApplications = useServerFn(listMarketplaceApplicationsForMyBrand);
  const sendInvite = useServerFn(sendMarketplaceInvitation);
  const reviewApplication = useServerFn(reviewMarketplaceApplication);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [accountType, setAccountType] = useState("personal");
  const [featureEnabled, setFeatureEnabled] = useState(false);
  const [approvalStatus, setApprovalStatus] = useState("not_submitted");
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [creators, setCreators] = useState<any[]>([]);
  const [applications, setApplications] = useState<any[]>([]);
  const [selectedCampaignId, setSelectedCampaignId] = useState("");
  const [inviteMessage, setInviteMessage] = useState("");
  const [invitingId, setInvitingId] = useState<string | null>(null);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [brandName, setBrandName] = useState("");
  const [brandDescription, setBrandDescription] = useState("");
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [budgetMin, setBudgetMin] = useState("1000");
  const [budgetMax, setBudgetMax] = useState("5000");
  const [currency, setCurrency] = useState<"KES" | "USD">("KES");
  const [visibility, setVisibility] = useState<"public" | "invitation_only">("public");
  const [deadline, setDeadline] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const result = await loadBrand();
      setAccountType(result.accountType);
      setFeatureEnabled(result.featureEnabled);
      setApprovalStatus(result.approval.status);
      setBrandName(result.brand?.brand_name ?? result.displayName ?? "");
      setBrandDescription(result.brand?.description ?? "");
      setWebsiteUrl(result.brand?.website_url ?? "");
      if (result.featureEnabled && result.approval.status === "approved" && result.accountType === "business") {
        const [campaignResult, creatorResult, applicationResult] = await Promise.all([
          loadCampaigns(), loadCreators({ data: { limit: 30 } }), loadApplications(),
        ]);
        setCampaigns(campaignResult.campaigns);
        setCreators(creatorResult.creators);
        setApplications(applicationResult.applications);
        setSelectedCampaignId((current) => current || campaignResult.campaigns.find((item: Campaign) => item.status === "published")?.id || "");
      } else {
        setCampaigns([]);
        setCreators([]);
        setApplications([]);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load Brand Marketplace.");
    } finally {
      setLoading(false);
    }
  }, [loadBrand, loadCampaigns, loadCreators, loadApplications]);

  useEffect(() => { void refresh(); }, [refresh]);

  async function saveBrandProfile() {
    if (brandName.trim().length < 2) return toast.error("Enter your brand or business name.");
    setSaving(true);
    try {
      await saveBrand({
        data: { brandName, description: brandDescription, websiteUrl, topicTags: [] },
      });
      toast.success("Brand profile saved.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save brand profile.");
    } finally {
      setSaving(false);
    }
  }

  async function saveCampaign() {
    const minimum = Number(budgetMin);
    const maximum = Number(budgetMax);
    if (title.trim().length < 3 || description.trim().length < 10 || !Number.isFinite(minimum) || !Number.isFinite(maximum) || minimum < 0 || maximum < minimum) {
      return toast.error("Check the campaign title, description and budget range.");
    }
    setSaving(true);
    try {
      const result = await saveDraft({
        data: {
          title, description, budgetMin: minimum, budgetMax: maximum, currency, visibility,
          objective: "", deliverables: [], platforms: [], topicTags: [], requirements: "",
          applicationDeadline: deadline ? new Date(deadline + "T23:59:59.000Z").toISOString() : null,
        },
      });
      toast.success("Campaign draft saved.");
      setTitle("");
      setDescription("");
      await refresh();
      return result;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save campaign draft.");
    } finally {
      setSaving(false);
    }
  }

  async function publishCampaign(campaignId: string) {
    setPublishingId(campaignId);
    try {
      await publish({ data: { campaignId } });
      toast.success("Campaign published.");
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not publish campaign.");
    } finally {
      setPublishingId(null);
    }
  }

  const approved = approvalStatus === "approved";

  return (
    <section aria-labelledby="brand-marketplace" className="space-y-3 rounded-2xl border border-cyan-500/20 bg-cyan-500/5 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-cyan-300">Nexora Brand Marketplace</p>
          <h3 id="brand-marketplace" className="mt-1 text-base font-semibold">Brand campaigns & creator partnerships</h3>
          <p className="mt-1 text-xs text-muted-foreground">Create campaign briefs and connect with eligible Nexora creators. Campaign budgets are informational only in this stage; payments and escrow are not active.</p>
        </div>
        <Megaphone className="h-5 w-5 shrink-0 text-cyan-300" />
      </div>

      {loading ? <div className="flex items-center gap-2 py-5 text-xs text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading brand access…</div> : <>
        {accountType !== "business" ? (
          <div className="rounded-xl border bg-background/70 p-3 text-xs text-muted-foreground">Brand Marketplace is available to Business accounts. Switch to or create a Business account to continue.</div>
        ) : <>
          <div className="flex items-center justify-between gap-3 rounded-xl border bg-background/70 p-3">
            <div className="flex items-center gap-2"><Store className="h-4 w-4 text-cyan-300" /><div><p className="text-sm font-semibold">Brand approval</p><p className="text-[11px] text-muted-foreground">{approved ? "Approved by Nexora Admin" : "Marketplace access is awaiting Nexora Admin approval."}</p></div></div>
            <span className={approved ? "rounded-full bg-emerald-500/10 px-2 py-1 text-[10px] font-semibold text-emerald-300" : "rounded-full bg-amber-500/10 px-2 py-1 text-[10px] font-semibold text-amber-300"}>{approvalStatus.replaceAll("_", " ")}</span>
          </div>

          {!featureEnabled && <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 text-xs text-muted-foreground"><ShieldCheck className="mr-1 inline h-4 w-4 text-amber-300" /> Creator Marketplace is not open yet. Your profile and campaign actions will become available when Nexora enables the feature.</div>}

          <div className="space-y-2 rounded-xl border bg-background/70 p-3">
            <div className="flex items-center gap-2"><BriefcaseBusiness className="h-4 w-4 text-cyan-300" /><h4 className="text-sm font-semibold">Brand profile</h4></div>
            <Input aria-label="Brand name" placeholder="Brand or business name" value={brandName} onChange={(event) => setBrandName(event.target.value)} maxLength={120} />
            <Textarea aria-label="Brand description" placeholder="Tell creators about your brand" value={brandDescription} onChange={(event) => setBrandDescription(event.target.value)} maxLength={2000} />
            <Input aria-label="Website URL" placeholder="Website URL (optional)" value={websiteUrl} onChange={(event) => setWebsiteUrl(event.target.value)} />
            <Button type="button" variant="outline" disabled={!featureEnabled || saving} onClick={() => void saveBrandProfile()}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save brand profile</Button>
          </div>

          {approved && featureEnabled ? <>
            <div className="space-y-2 rounded-xl border bg-background/70 p-3">
              <h4 className="text-sm font-semibold">Create campaign brief</h4>
              <Input aria-label="Campaign title" placeholder="Campaign title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={140} />
              <Textarea aria-label="Campaign description" placeholder="Describe the collaboration, content and expected result" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={5000} />
              <div className="grid grid-cols-2 gap-2">
                <Input aria-label="Minimum budget" inputMode="decimal" placeholder="Minimum budget" value={budgetMin} onChange={(event) => setBudgetMin(event.target.value.replace(/[^\d.]/g, ""))} />
                <Input aria-label="Maximum budget" inputMode="decimal" placeholder="Maximum budget" value={budgetMax} onChange={(event) => setBudgetMax(event.target.value.replace(/[^\d.]/g, ""))} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1 text-xs text-muted-foreground">Currency<select value={currency} onChange={(event) => setCurrency(event.target.value as "KES" | "USD")} className="w-full rounded-lg border bg-background px-3 py-2 text-sm text-foreground"><option value="KES">KES</option><option value="USD">USD</option></select></label>
                <label className="space-y-1 text-xs text-muted-foreground">Visibility<select value={visibility} onChange={(event) => setVisibility(event.target.value as "public" | "invitation_only")} className="w-full rounded-lg border bg-background px-3 py-2 text-sm text-foreground"><option value="public">Public brief</option><option value="invitation_only">Invitation only</option></select></label>
              </div>
              <label className="block space-y-1 text-xs text-muted-foreground">Application deadline (optional)<Input type="date" value={deadline} onChange={(event) => setDeadline(event.target.value)} /></label>
              <Button type="button" disabled={saving} onClick={() => void saveCampaign()}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save campaign draft</Button>
              <p className="text-[10px] text-muted-foreground">Saving creates a private draft. Publish it when the brief is ready. No payment is collected in Stage 2.</p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between"><h4 className="text-sm font-semibold">Your campaign briefs</h4><Button type="button" size="sm" variant="ghost" onClick={() => void refresh()}>Refresh</Button></div>
              {campaigns.length === 0 ? <p className="rounded-xl border bg-background/50 p-3 text-xs text-muted-foreground">No campaign briefs yet.</p> : campaigns.map((campaign) => <article key={campaign.id} className="space-y-2 rounded-xl border bg-background/70 p-3">
                <div className="flex items-start justify-between gap-2"><div><p className="text-sm font-semibold">{campaign.title}</p><p className="text-[11px] text-muted-foreground">{campaign.visibility === "public" ? "Public brief" : "Invitation only"} · {campaign.currency} {Number(campaign.budget_min).toLocaleString()}–{Number(campaign.budget_max).toLocaleString()}</p></div><span className="rounded-full bg-muted px-2 py-1 text-[10px] capitalize">{campaign.status}</span></div>
                {campaign.status === "draft" && <Button type="button" size="sm" disabled={publishingId === campaign.id} onClick={() => void publishCampaign(campaign.id)}>{publishingId === campaign.id && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}Publish brief</Button>}
              </article>)}
            </div>

            <div className="space-y-3 rounded-xl border bg-background/70 p-3">
              <div className="flex items-center gap-2"><Users className="h-4 w-4 text-cyan-300" /><h4 className="text-sm font-semibold">Discover eligible creators</h4></div>
              <p className="text-[11px] text-muted-foreground">Only creators meeting the 1,000-follower and public-profile requirements appear here.</p>
              <label className="block space-y-1 text-xs text-muted-foreground">Invite them to campaign<select value={selectedCampaignId} onChange={event => setSelectedCampaignId(event.target.value)} className="w-full rounded-lg border bg-background px-3 py-2 text-sm text-foreground"><option value="">Select a published campaign</option>{campaigns.filter(item => item.status === "published").map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
              <Textarea value={inviteMessage} onChange={event => setInviteMessage(event.target.value)} maxLength={2000} placeholder="Optional private invitation message" />
              {creators.length === 0 ? <p className="rounded-lg border p-3 text-xs text-muted-foreground">No creators currently meet all Marketplace eligibility requirements.</p> : creators.map((creator) => <div key={creator.user_id} className="flex items-center justify-between gap-3 border-t pt-3">
                <div className="min-w-0"><p className="truncate text-sm font-semibold">{creator.display_name || creator.handle}</p><p className="truncate text-[11px] text-muted-foreground">@{creator.handle} · {creator.profile_category} · {Number(creator.follower_count).toLocaleString()} followers</p><p className="truncate text-[10px] text-muted-foreground">{(creator.topic_tags || []).join(" · ")}</p></div>
                <Button type="button" size="sm" variant="outline" disabled={!selectedCampaignId || invitingId === creator.user_id} onClick={async () => { setInvitingId(creator.user_id); try { await sendInvite({ data: { campaignId: selectedCampaignId, creatorId: creator.user_id, message: inviteMessage, currency: "KES", offerAmount: null } }); toast.success("Private invitation sent."); setInviteMessage(""); await refresh(); } catch (error) { toast.error(error instanceof Error ? error.message : "Could not send invitation."); } finally { setInvitingId(null); } }}><UserPlus className="mr-1 h-3.5 w-3.5" /> Invite</Button>
              </div>)}
            </div>

            <div className="space-y-3 rounded-xl border bg-background/70 p-3">
              <div className="flex items-center gap-2"><Inbox className="h-4 w-4 text-violet-300" /><h4 className="text-sm font-semibold">Applications received</h4></div>
              {applications.length === 0 ? <p className="text-xs text-muted-foreground">No creator applications yet.</p> : applications.map((application) => <article key={application.id} className="space-y-2 border-t pt-3">
                <div className="flex items-start justify-between gap-2"><div><p className="text-sm font-semibold">{application.creator?.display_name || application.creator?.handle || "Creator"}</p><p className="text-[11px] text-muted-foreground">@{application.creator?.handle || "creator"} · {application.campaign?.title || "Campaign"}</p></div><span className="rounded-full bg-muted px-2 py-1 text-[10px] capitalize">{application.status}</span></div>
                <p className="whitespace-pre-wrap text-xs text-muted-foreground">{application.proposal}</p>
                {application.proposed_rate !== null && <p className="text-xs font-semibold">Proposed rate: {application.proposed_currency} {Number(application.proposed_rate).toLocaleString()}</p>}
                {["submitted", "shortlisted"].includes(application.status) && <div className="flex flex-wrap gap-2">{(["shortlisted", "accepted", "rejected"] as const).map(decision => <Button key={decision} type="button" size="sm" variant={decision === "accepted" ? "default" : "outline"} disabled={reviewingId === application.id} onClick={async () => { setReviewingId(application.id); try { await reviewApplication({ data: { applicationId: application.id, decision, response: "" } }); toast.success("Application " + decision + "."); await refresh(); } catch (error) { toast.error(error instanceof Error ? error.message : "Could not review application."); } finally { setReviewingId(null); } }}>{decision}</Button>)}</div>}
              </article>)}
            </div>
          </> : <div className="rounded-xl border bg-background/50 p-3 text-xs text-muted-foreground">Campaign publishing, creator discovery and invitations require both an active Marketplace launch and independent Nexora Admin brand approval.</div>}
        </>}
      </>}
      <div className="flex items-center gap-2 border-t pt-3 text-[10px] text-muted-foreground"><BadgeCheck className="h-3.5 w-3.5 text-emerald-300" /> Paid partnership disclosure and payment safeguards will be added in later rollout stages.</div>
    </section>
  );
}
