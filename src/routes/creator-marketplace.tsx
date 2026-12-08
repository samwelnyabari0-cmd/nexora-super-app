import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, BriefcaseBusiness, Check, ChevronRight, Circle, Inbox, LockKeyhole, Save, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";

export const Route = createFileRoute("/creator-marketplace")({
  head: () => ({ meta: [{ title: "Creator Marketplace — NEXORA" }] }),
  component: CreatorMarketplaceSetup,
});

type MarketplaceProfile = {
  topic_tags: string[];
  rate_reel_kes: number; rate_post_kes: number; rate_video_kes: number;
  rate_reel_usd: number; rate_post_usd: number; rate_video_usd: number;
  min_budget_kes: number; min_budget_usd: number;
  is_open_for_campaigns: boolean; manually_approve_brand_tags: boolean; status: string;
};

const emptyProfile: MarketplaceProfile = {
  topic_tags: [], rate_reel_kes: 0, rate_post_kes: 0, rate_video_kes: 0,
  rate_reel_usd: 0, rate_post_usd: 0, rate_video_usd: 0,
  min_budget_kes: 0, min_budget_usd: 0, is_open_for_campaigns: false,
  manually_approve_brand_tags: true, status: "pending",
};
const tagOptions = ["Technology", "Gaming", "Fashion", "Beauty", "Sports", "Fitness", "Music", "Comedy", "Travel", "Food", "Education", "Lifestyle", "Business", "Photography"];

function CreatorMarketplaceSetup() {
  const { user } = useSession();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [profile, setProfile] = useState<MarketplaceProfile>(emptyProfile);
  const [profileInfo, setProfileInfo] = useState<{ accountType: string; category: string; discoverable: boolean; privateProfile: boolean; createdAt: string | null } | null>(null);
  const [followers, setFollowers] = useState(0);
  const [publicPosts, setPublicPosts] = useState(0);
  const [recentPosts, setRecentPosts] = useState(0);
  const [marketplaceEnabled, setMarketplaceEnabled] = useState(false);
  const [emailVerified, setEmailVerified] = useState(false);
  const [phoneVerified, setPhoneVerified] = useState(false);
  const [tags, setTags] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!user) { setLoading(false); return; }
      const [p, mp, f, posts, flag] = await Promise.all([
        (supabase as any).from("profiles").select("account_type,profile_category,discoverable,private_profile,created_at").eq("id", user.id).maybeSingle(),
        (supabase as any).from("creator_marketplace_profiles").select("*").eq("user_id", user.id).maybeSingle(),
        (supabase as any).from("user_follows").select("follower_id", { count: "exact", head: true }).eq("following_id", user.id),
        (supabase as any).from("posts").select("id,created_at,audience").eq("author_id", user.id),
        (supabase as any).from("nexora_feature_flags").select("enabled").eq("flag_key", "creator_marketplace_enabled").maybeSingle(),
      ]);
      if (!active) return;
      if (p.error) toast.error("Could not load your profile eligibility.");
      else if (p.data) setProfileInfo({
        accountType: p.data.account_type ?? "personal",
        category: p.data.profile_category ?? "",
        discoverable: Boolean(p.data.discoverable),
        privateProfile: Boolean(p.data.private_profile),
        createdAt: p.data.created_at ?? null,
      });
      if (mp.error && mp.error.code !== "PGRST116") console.error("Marketplace profile load failed", mp.error);
      if (mp.data) {
        setProfile({ ...emptyProfile, ...mp.data, topic_tags: Array.isArray(mp.data.topic_tags) ? mp.data.topic_tags.slice(0, 3) : [] });
        setTags(Array.isArray(mp.data.topic_tags) ? mp.data.topic_tags.slice(0, 3) : []);
      }
      setFollowers(f.count ?? 0);
      const visible = (posts.data ?? []).filter((post: any) => post.audience !== "private");
      setPublicPosts(visible.length);
      setRecentPosts(visible.filter((post: any) => Date.now() - new Date(post.created_at).getTime() <= 30 * 86400000).length);
      setMarketplaceEnabled(Boolean(flag.data?.enabled));
      setEmailVerified(Boolean((user as any).email_confirmed_at));
      setPhoneVerified(Boolean((user as any).phone_confirmed_at));
      setLoading(false);
    };
    void load();
    return () => { active = false; };
  }, [user?.id]);

  const accountDays = profileInfo?.createdAt ? Math.max(0, Math.floor((Date.now() - new Date(profileInfo.createdAt).getTime()) / 86400000)) : 0;
  const checks = useMemo(() => [
    { label: "Creator or Business account with category", detail: profileInfo?.category || "Choose a profile category in Profile Settings", done: Boolean(profileInfo && ["creator", "business"].includes(profileInfo.accountType) && profileInfo.category) },
    { label: "At least 1,000 genuine followers", detail: `${followers.toLocaleString()} / 1,000 followers`, done: followers >= 1000, progress: Math.min(100, followers / 10) },
    { label: "Account at least 30 days old", detail: `${accountDays} / 30 days`, done: accountDays >= 30, progress: Math.min(100, accountDays / 0.3) },
    { label: "At least 10 public posts", detail: `${publicPosts} / 10 posts`, done: publicPosts >= 10, progress: Math.min(100, publicPosts * 10) },
    { label: "At least 3 public posts in the last 30 days", detail: `${recentPosts} / 3 recent posts`, done: recentPosts >= 3, progress: Math.min(100, recentPosts / 3 * 100) },
    { label: "Public profile and discovery enabled", detail: profileInfo?.privateProfile ? "Turn off private profile" : "Enable profile discovery in Profile Settings", done: Boolean(profileInfo && !profileInfo.privateProfile && profileInfo.discoverable) },
  ], [profileInfo, followers, accountDays, publicPosts, recentPosts]);
  const completed = checks.filter((item) => item.done).length;
  const allEligible = completed === checks.length;

  function update<K extends keyof MarketplaceProfile>(key: K, value: MarketplaceProfile[K]) {
    setProfile((current) => ({ ...current, [key]: value }));
  }
  function toggleTag(tag: string) {
    setTags((current) => current.includes(tag) ? current.filter((item) => item !== tag) : current.length < 3 ? [...current, tag] : current);
  }
  async function save() {
    if (!user) { toast.error("Sign in to set up your media kit."); return; }
    setSaving(true);
    const payload = {
      user_id: user.id, topic_tags: tags,
      rate_reel_kes: Number(profile.rate_reel_kes) || 0, rate_post_kes: Number(profile.rate_post_kes) || 0, rate_video_kes: Number(profile.rate_video_kes) || 0,
      rate_reel_usd: Number(profile.rate_reel_usd) || 0, rate_post_usd: Number(profile.rate_post_usd) || 0, rate_video_usd: Number(profile.rate_video_usd) || 0,
      min_budget_kes: Number(profile.min_budget_kes) || 0, min_budget_usd: Number(profile.min_budget_usd) || 0,
      is_open_for_campaigns: Boolean(profile.is_open_for_campaigns), manually_approve_brand_tags: Boolean(profile.manually_approve_brand_tags),
    };
    const { error } = await (supabase as any).from("creator_marketplace_profiles").upsert(payload, { onConflict: "user_id" });
    setSaving(false);
    if (error) { console.error("Marketplace setup save failed", error); toast.error("Could not save Marketplace settings. Apply the Marketplace database migration first."); return; }
    toast.success("Creator Marketplace media kit saved.");
  }

  type RateField = "rate_reel_kes" | "rate_post_kes" | "rate_video_kes" | "min_budget_kes" | "rate_reel_usd" | "rate_post_usd" | "rate_video_usd" | "min_budget_usd";
  const field = (label: string, key: RateField, currency: string) => (
    <label className="block min-w-0 space-y-1"><span className="text-xs font-medium">{label} · {currency}</span><input type="number" min="0" step="0.01" inputMode="decimal" value={String(profile[key] ?? 0)} onChange={(e) => update(key, Number(e.target.value))} className="w-full rounded-lg border bg-background px-3 py-2 text-sm" /></label>
  );

  if (!user) return <main className="mx-auto max-w-xl p-5"><p className="text-sm">Sign in to set up your Creator Marketplace media kit.</p><Link to="/auth" className="mt-3 inline-flex text-sm text-violet-400">Sign in <ChevronRight className="h-4 w-4" /></Link></main>;

  return <main className="mx-auto w-full max-w-2xl space-y-4 px-3 pb-24 pt-4 sm:px-5">
    <header className="flex items-center gap-3 border-b pb-3"><Link to="/wallet" aria-label="Back to Wallet" className="rounded-full p-2 hover:bg-muted"><ArrowLeft className="h-5 w-5" /></Link><div className="min-w-0 flex-1"><h1 className="text-base font-semibold">Creator Marketplace</h1><p className="text-[11px] text-muted-foreground">Brand campaign setup & media kit</p></div><span className="rounded-full bg-amber-500/10 px-2.5 py-1 text-[10px] font-semibold text-amber-300">Setup</span></header>
    <nav className="grid grid-cols-2 gap-2" aria-label="Marketplace navigation">
      <Link to="/creator-marketplace/campaigns" className="flex items-center justify-center gap-2 rounded-xl border bg-card px-3 py-3 text-xs font-semibold"><BriefcaseBusiness className="h-4 w-4 text-cyan-300" /> Browse campaigns</Link>
      <Link to="/creator-marketplace/inbox" className="flex items-center justify-center gap-2 rounded-xl border bg-card px-3 py-3 text-xs font-semibold"><Inbox className="h-4 w-4 text-violet-300" /> My opportunities</Link>
    </nav>
    {loading ? <p className="py-10 text-center text-sm text-muted-foreground">Loading your eligibility…</p> : <>
      <section className="space-y-3 border-b pb-4">
        <button type="button" className="flex w-full items-center gap-3 text-left" onClick={(e) => (e.currentTarget.nextElementSibling as HTMLElement | null)?.classList.toggle("hidden")}>
          <span className={allEligible ? "text-emerald-400" : "text-amber-300"}>{allEligible ? <Check className="h-5 w-5" /> : <Circle className="h-5 w-5" />}</span><span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{allEligible ? "Eligible" : `Not eligible yet · ${completed}/${checks.length}`}</span><span className="block text-[11px] text-muted-foreground">1,000 genuine followers and all profile requirements are mandatory.</span></span><ChevronRight className="h-4 w-4" />
        </button>
        <div className="hidden space-y-3 pl-8">
          <div className="h-1 overflow-hidden rounded-full bg-muted"><div className="h-full bg-violet-500" style={{ width: `${completed / checks.length * 100}%` }} /></div>
          {checks.map((item) => <div key={item.label} className="flex items-start gap-2"><span className={item.done ? "text-emerald-400" : "text-muted-foreground"}>{item.done ? <Check className="h-4 w-4" /> : <Circle className="h-4 w-4" />}</span><div className="min-w-0 flex-1"><div className="flex justify-between gap-2"><span className="text-xs font-medium">{item.label}</span><span className="text-[10px] text-muted-foreground">{item.done ? "Complete" : "In progress"}</span></div><p className="text-[10px] text-muted-foreground">{item.detail}</p>{"progress" in item && <div className="mt-1 h-1 rounded-full bg-muted"><div className="h-1 rounded-full bg-violet-500" style={{ width: `${item.progress}%` }} /></div>}</div></div>)}
        </div>
      </section>
      <section className="space-y-2 border-b pb-4"><h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Paid partnership & campaign controls</h2>
        <p className="text-xs text-muted-foreground">Profile category · <strong className="text-foreground">{profileInfo?.category || "Not selected"}</strong></p>
        <div className="flex items-center justify-between gap-3 py-2"><div><p className="text-sm font-medium">Open to brand campaigns</p><p className="text-[11px] text-muted-foreground">Allow verified brands to discover your profile.</p></div><input aria-label="Open to brand campaigns" type="checkbox" checked={profile.is_open_for_campaigns} onChange={(e) => update("is_open_for_campaigns", e.target.checked)} className="h-5 w-5 accent-violet-500" /></div>
        <p className="text-[10px] text-muted-foreground">Your availability is saved as a preference. It does not publish your profile or activate campaign discovery while Nexora Marketplace is disabled or your profile is not approved.</p>
        <div className="flex items-center justify-between gap-3 py-2"><div><p className="text-sm font-medium">Manually approve brand tags</p><p className="text-[11px] text-muted-foreground">Review paid partnership brand tags before they appear.</p></div><input aria-label="Manually approve brand tags" type="checkbox" checked={profile.manually_approve_brand_tags} onChange={(e) => update("manually_approve_brand_tags", e.target.checked)} className="h-5 w-5 accent-violet-500" /></div>
      </section>
      <section className="space-y-3 border-b pb-4"><h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Media kit · primary niche & topics</h2>
        <p className="text-xs text-muted-foreground">Your niche is taken from Profile Category. Choose up to three topic tags.</p>
        <div className="flex flex-wrap gap-2">{tagOptions.map((tag) => <button type="button" key={tag} onClick={() => toggleTag(tag)} className={`rounded-full border px-3 py-1.5 text-[11px] ${tags.includes(tag) ? "border-violet-400 bg-violet-500/15 text-violet-200" : "text-muted-foreground"}`}>{tag}</button>)}</div>
        <p className="text-[10px] text-muted-foreground">{tags.length}/3 topics selected</p>
      </section>
      <section className="space-y-3 border-b pb-4"><h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Deliverable rates</h2>
        <div className="grid grid-cols-2 gap-3"><div className="col-span-2 text-xs font-semibold">Kenyan shillings (KES)</div>{field("Reel / Short video", "rate_reel_kes", "KES")}{field("Photo / Carousel post", "rate_post_kes", "KES")}{field("Long-form video / Live mention", "rate_video_kes", "KES")}{field("Minimum campaign budget", "min_budget_kes", "KES")}<div className="col-span-2 border-t pt-2 text-xs font-semibold">US dollars (USD)</div>{field("Reel / Short video", "rate_reel_usd", "USD")}{field("Photo / Carousel post", "rate_post_usd", "USD")}{field("Long-form video / Live mention", "rate_video_usd", "USD")}{field("Minimum campaign budget", "min_budget_usd", "USD")}</div>
      </section>
      <section className="space-y-3 border-b pb-4"><h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Trust & payouts</h2>
        <div className="flex items-center justify-between gap-3"><div><p className="text-sm font-medium">Email verification</p><p className="text-[11px] text-muted-foreground">{emailVerified ? "Verified" : "Verify your email address"}</p></div><span className={emailVerified ? "text-emerald-400" : "text-amber-300"}>{emailVerified ? <Check className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}</span></div>
        <div className="flex items-center justify-between gap-3"><div><p className="text-sm font-medium">Phone verification</p><p className="text-[11px] text-muted-foreground">{phoneVerified ? "Verified" : "Verification required"}</p></div><span className={phoneVerified ? "text-emerald-400" : "text-amber-300"}>{phoneVerified ? <Check className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}</span></div>
        <Link to="/profile/verification" className="flex items-center justify-between py-2 text-sm"><span className="flex items-center gap-2"><ShieldCheck className="h-4 w-4" /> KYC identity verification</span><ChevronRight className="h-4 w-4" /></Link>
        <Link to="/wallet" className="flex items-center justify-between py-2 text-sm"><span className="flex items-center gap-2"><LockKeyhole className="h-4 w-4" /> Payout method & Wallet</span><ChevronRight className="h-4 w-4" /></Link>
        <p className="text-[10px] text-muted-foreground">KYC, verified payout destination, age 18+ and account-standing checks are required before paid offers can be accepted or paid. Some checks require secure review and are not assumed complete here.</p>
      </section>
      <section className="space-y-2 py-2"><div className="flex items-center gap-2"><LockKeyhole className="h-4 w-4 text-amber-300" /><h2 className="text-sm font-semibold">Marketplace launch status</h2></div><p className="text-xs text-muted-foreground">{marketplaceEnabled ? "Marketplace feature flag is enabled, but creator approval and payment readiness are still required." : "Brand discovery is not active yet. Your setup can be saved, but the marketplace remains closed until Nexora Admin enables it."}</p><p className="text-[10px] text-muted-foreground">Approval status: <span className="capitalize">{profile.status.replaceAll("_", " ")}</span></p></section>
      <div className="sticky bottom-3 flex gap-2 rounded-xl border bg-background/95 p-2 shadow-lg backdrop-blur"><Button type="button" onClick={() => void save()} disabled={saving} className="w-full"><Save className="mr-2 h-4 w-4" />{saving ? "Saving…" : "Save media kit & settings"}</Button></div>
    </>}
  </main>;
}
