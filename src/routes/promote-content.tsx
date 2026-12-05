import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, Eye, Heart, MessageCircle, Play, Video, Image as ImageIcon, Wallet, ShieldCheck, TrendingUp, Megaphone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/nexora/ui";
import { fmtKES } from "@/features/core/data";
import { useSession } from "@/lib/session";
import { supabase } from "@/integrations/supabase/client";
import { initBoostPaystackCheckout, launchWalletBoost, verifyBoostPaystackPayment } from "@/lib/paystack.functions";
import { cancelBoostCampaign } from "@/lib/promotion-refunds.functions";

export const Route = createFileRoute("/promote-content")({ head: () => ({ meta: [{ title: "Promote content — NEXORA" }, { name: "description", content: "Plan content boosts and sponsored pins on Nexora." }] }), component: PromoteContentPage });
type Post = { id: string; caption: string | null; content_type: string; view_count: number | null; like_count: number | null; comment_count: number | null; thumbnail_url: string | null; media_url: string | null };
type Tab = "boost" | "pin" | "campaigns";
const budgets = [100, 250, 500, 1500, 5000];
const durations = [1, 3, 7, 14];
const field = "mt-1.5 w-full min-w-0 rounded-xl border border-white/10 bg-[#111119] px-3 py-3 text-sm text-white";
function PromoteContentPage() {
  const { user, ready } = useSession();
  const walletLaunch = useServerFn(launchWalletBoost);
  const paystackLaunch = useServerFn(initBoostPaystackCheckout);
  const verifyPaystack = useServerFn(verifyBoostPaystackPayment);
  const cancelCampaign = useServerFn(cancelBoostCampaign);
  const [tab, setTab] = useState<Tab>("boost");
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [goal, setGoal] = useState("views");
  const [location, setLocation] = useState("Kenya");
  const [age, setAge] = useState("18+");
  const [gender, setGender] = useState("all");
  const [interest, setInterest] = useState("all");
  const [budget, setBudget] = useState(250);
  const [days, setDays] = useState(3);
  const [payment, setPayment] = useState("wallet");
  const [walletBalance, setWalletBalance] = useState(0);
  const [launching, setLaunching] = useState(false);
  const [launchRequestId, setLaunchRequestId] = useState("");
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [campaignStats, setCampaignStats] = useState<Record<string, any>>({});
  const [campaignError, setCampaignError] = useState("");
  const targeting = useMemo(() => ({ location, age, gender, interest }), [location, age, gender, interest]);
  const refreshCampaigns = async () => {
    if (!user?.id) return;
    await (supabase as any).rpc("settle_my_expired_boost_campaigns");
    const [{ data, error: campaignQueryError }, { data: ledger, error: ledgerError }, { data: stats }] = await Promise.all([
      (supabase as any).from("boost_campaigns").select("id,post_id,goal,daily_budget,total_budget,spent_amount,status,payment_method,starts_at,ends_at,created_at").eq("owner_id", user.id).order("created_at", { ascending: false }).limit(30),
      (supabase as any).from("wallet_txns").select("kind,amount,status,verified_at").eq("user_id", user.id).eq("currency", "KES"),
      (supabase as any).rpc("get_my_boost_campaign_stats"),
    ]);
    if (campaignQueryError) setCampaignError(campaignQueryError.message);
    else { setCampaigns(data ?? []); setCampaignError(""); }
    setCampaignStats(Object.fromEntries((stats ?? []).map((row: any) => [row.campaign_id, row])));
    if (!ledgerError) setWalletBalance((ledger ?? []).reduce((sum: number, row: any) => sum + (row.status === "completed" && (row.kind === "out" || row.verified_at) ? (row.kind === "in" ? 1 : -1) * Number(row.amount) : 0), 0));
  };
  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!ready) return;
      if (!user?.id) { setError("Sign in to choose your published content."); setLoading(false); return; }
      const { data, error: queryError } = await (supabase as any).from("user_media_posts").select("id,caption,content_type,view_count,like_count,comment_count,thumbnail_url,media_url").eq("user_id", user.id).eq("audience", "public").order("created_at", { ascending: false }).limit(30);
      if (cancelled) return;
      if (queryError) setError("Could not load published content. Please try again.");
      else { const rows = (data ?? []) as Post[]; setPosts(rows); setSelectedId(rows[0]?.id ?? ""); }
      setLoading(false);
    }
    void load(); return () => { cancelled = true; };
  }, [ready, user?.id]);
  const selected = useMemo(() => posts.find(p => p.id === selectedId) ?? null, [posts, selectedId]);
  useEffect(() => { setLaunchRequestId(""); }, [selectedId, goal, budget, days, payment, targeting]);
  useEffect(() => { if (ready && user?.id) void refreshCampaigns(); }, [ready, user?.id]);
  useEffect(() => {
    if (!user?.id) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("boost") !== "return") return;
    const campaignId = url.searchParams.get("campaign_id");
    const reference = url.searchParams.get("reference") ?? url.searchParams.get("trxref");
    if (!campaignId || !reference) { toast.error("Missing Paystack campaign reference. Check your campaigns before retrying."); return; }
    void verifyPaystack({ data: { campaignId, reference } }).then(result => {
      if (result.paid) toast.success("Boost payment verified. Your campaign is active.");
      else toast.error(result.error ?? "Boost payment could not be verified.");
      void refreshCampaigns();
    }).catch(() => toast.error("Could not verify boost payment.")).finally(() => {
      window.history.replaceState({}, "", "/promote-content");
    });
  }, [user?.id, verifyPaystack]);
  const launchCampaign = async () => {
    if (!selected || launching) return;
    setLaunching(true);
    try {
      const requestId = launchRequestId || crypto.randomUUID();
      setLaunchRequestId(requestId);
      const input = { postId: selected.id, dailyBudget: budget, durationDays: days, goal: goal as "views" | "profile" | "messages" | "pin", targeting, requestId };
      if (payment === "wallet") {
        const result = await walletLaunch({ data: input });
        if (!result.success) throw new Error(result.error ?? "Could not launch campaign.");
        toast.success(`Campaign launched. Budget ${fmtKES(totalBudget)} plus commission ${fmtKES(Math.round(totalBudget * 10) / 100)} charged. Your budget is reserved for delivery.`);
        setLaunchRequestId("");
        setTab("campaigns");
        await refreshCampaigns();
      } else {
        const result = await paystackLaunch({ data: input });
        if (!result.success || !result.authorizationUrl) throw new Error(result.error ?? "Could not start Paystack checkout.");
        window.location.assign(result.authorizationUrl);
      }
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not launch campaign."); }
    finally { setLaunching(false); }
  };
  const changeCampaign = async (id: string, action: "pause" | "resume" | "cancel") => {
    if (action === "cancel") {
      const result = await cancelCampaign({ data: { campaignId: id } });
      if (!result.success) { toast.error("error" in result ? result.error : "Could not cancel campaign."); return; }
      const walletRefund = "walletRefund" in result ? Number(result.walletRefund ?? 0) : 0;
      const refundStatus = "refundStatus" in result ? result.refundStatus : undefined;
      const message = "message" in result ? result.message : "Campaign cancelled.";
      if (walletRefund > 0) toast.success(`KES ${walletRefund.toLocaleString("en-KE")} returned to your Nexora Wallet.`);
      else if (refundStatus && refundStatus !== "not_required") toast.info(`Paystack refund: ${refundStatus}. ${message ?? ""}`);
      else toast.info(message ?? "Campaign cancelled.");
      await refreshCampaigns();
      return;
    }
    const { data, error: actionError } = await (supabase as any).rpc("set_boost_campaign_status", { p_campaign_id: id, p_action: action });
    if (actionError) { toast.error(actionError.message); return; }
    toast.success(`Campaign ${action}d.`);
    await refreshCampaigns();
  };
  // These are transparent planning assumptions, not guaranteed ad-network rates.
  // Budget presets are daily budgets; duration determines total campaign spend.
  const totalBudget = budget * days;
  const objectiveRates: Record<string, { cpm: number; outcome: string; rate: number }> = {
    views: { cpm: 150, outcome: "Estimated video views", rate: 0.72 },
    profile: { cpm: 220, outcome: "Estimated profile visits", rate: 0.018 },
    messages: { cpm: 300, outcome: "Estimated messages / enquiries", rate: 0.004 },
    pin: { cpm: 200, outcome: "Estimated sponsored impressions", rate: 1 },
  };
  const targetingFactor = (location === "Kenya" || location === "All Kenya" ? 1 : 0.88)
    * (age === "18+" && gender === "all" && interest === "all" ? 1 : 0.9)
    * (interest === "all" ? 1 : 0.92);
  const selectedRate = objectiveRates[goal] ?? objectiveRates.views;
  const impressions = Math.max(0, Math.floor(totalBudget / selectedRate.cpm * 1000 * targetingFactor));
  const expectedOutcome = Math.floor(impressions * selectedRate.rate);
  const dailyImpressions = Math.max(0, Math.floor(budget / selectedRate.cpm * 1000 * targetingFactor));
  const goals = [{ id: "views", label: "More views & reach" }, { id: "profile", label: "Profile visits & followers" }, { id: "messages", label: "Messages & enquiries" }, { id: "pin", label: "Sponsored pin visibility" }];
  return <main className="mx-auto w-full min-w-0 max-w-3xl space-y-4 overflow-x-clip px-3 pb-24 sm:px-4">
    <header className="flex items-center gap-3 pt-2"><Link to="/dashboard" aria-label="Back to Creator Dashboard" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/10 bg-[#14141B]"><ArrowLeft className="h-5 w-5"/></Link><div className="min-w-0 flex-1"><p className="text-[10px] font-semibold uppercase tracking-[.2em] text-violet-300">NEXORA · CREATOR GROWTH</p><h1 className="text-xl font-bold text-white">Promote content</h1><p className="text-xs text-white/50">Boost posts, pins & reach</p></div><Link to="/wallet" className="rounded-xl border border-white/10 p-2.5 text-violet-200"><Wallet className="h-4 w-4"/></Link></header>
    <section className="rounded-2xl border border-violet-400/20 bg-gradient-to-br from-[#25134b] via-[#151522] to-[#063c37] p-4 text-white"><div className="flex items-center justify-between gap-2"><div><p className="text-xs text-white/60">Promotion overview</p><h2 className="mt-1 text-lg font-bold">Your growth workspace</h2></div><span className="rounded-full bg-white/10 px-2 py-1 text-[10px]">Campaign ledger</span></div><div className="mt-4 grid grid-cols-2 gap-3"><div><p className="text-[10px] text-white/55">Active promotions</p><p className="text-2xl font-bold">{campaigns.filter(c => c.status === "active").length}</p></div><div><p className="text-[10px] text-white/55">Verified spend</p><p className="text-2xl font-bold">{fmtKES(campaigns.reduce((sum, c) => sum + Number(c.spent_amount || 0), 0))}</p><p className="text-[10px] text-white/45">KES · recorded delivery</p></div></div><p className="mt-2 text-[11px] text-white/55">Available wallet balance: {fmtKES(walletBalance)}</p></section>
    <div role="tablist" aria-label="Promotion tools" className="grid grid-cols-3 gap-1 rounded-2xl border border-white/10 bg-[#111119] p-1">{([{id:"boost",label:"Boost Post"},{id:"pin",label:"Sponsored Pin"},{id:"campaigns",label:"Campaigns"}] as const).map(t=><button key={t.id} type="button" role="tab" aria-selected={tab===t.id} onClick={()=>setTab(t.id)} className={`min-w-0 rounded-xl px-1 py-3 text-[11px] font-semibold sm:text-sm ${tab===t.id?"bg-gradient-to-r from-violet-600 to-indigo-600 text-white":"text-white/55"}`}>{t.label}</button>)}</div>
    {tab==="pin" && <Panel className="space-y-2 border-violet-400/20 bg-violet-500/[.06] text-white"><div className="flex items-center gap-2"><Megaphone className="h-4 w-4 text-violet-300"/><h2 className="font-semibold">Promote other creators</h2></div><p className="text-xs text-white/60">Browse open Sponsored Pin competitions, join as a promoter and get a unique share link. Eligible results are tracked securely and rewards are settled after campaign review.</p><Button asChild className="w-full"><Link to="/sponsored-pins">Browse Sponsored Pins</Link></Button></Panel>}
    {tab==="campaigns" ? <Panel className="space-y-3 border-white/10 bg-[#14141B] text-white"><div className="flex items-center gap-2"><TrendingUp className="h-5 w-5 text-violet-300"/><h2 className="font-semibold">Campaign performance</h2></div>{campaignError && <p className="text-xs text-rose-300">{campaignError}</p>}{campaigns.length ? campaigns.map(c => <div key={c.id} className="space-y-2 rounded-xl border border-white/10 p-3"><div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold capitalize">{c.goal} · {c.status.replace("_"," ")}</p><span className="text-[10px] text-white/50">{c.payment_method}</span></div><div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4"><div><p className="text-white/45">Budget</p><p>{fmtKES(c.total_budget)}</p></div><div><p className="text-white/45">Spent</p><p>{fmtKES(c.spent_amount)}</p></div><div><p className="text-white/45">Remaining</p><p>{fmtKES(Math.max(0, Number(c.total_budget)-Number(c.spent_amount)))}</p></div><div><p className="text-white/45">Impressions</p><p>{Number(campaignStats[c.id]?.impressions ?? 0).toLocaleString("en-KE")}</p></div></div><div className="h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-violet-400" style={{width: `${Math.min(100, Number(c.spent_amount)/Math.max(1,Number(c.total_budget))*100)}%`}}/></div>{c.status==="active" && <div className="flex gap-2"><Button size="sm" variant="outline" onClick={()=>void changeCampaign(c.id,"pause")}>Pause</Button><Button size="sm" variant="destructive" onClick={()=>void changeCampaign(c.id,"cancel")}>Cancel & refund</Button></div>}{c.status==="paused" && <div className="flex gap-2"><Button size="sm" onClick={()=>void changeCampaign(c.id,"resume")}>Resume</Button><Button size="sm" variant="destructive" onClick={()=>void changeCampaign(c.id,"cancel")}>Cancel & refund</Button></div>}</div>) : <div className="rounded-xl border border-dashed border-white/15 p-5 text-center"><Megaphone className="mx-auto h-7 w-7 text-white/30"/><p className="mt-2 text-sm font-semibold">No campaigns yet</p><p className="mt-1 text-xs text-white/45">Launch a boost to see payment status and campaign budget here.</p></div>}<Button className="w-full" onClick={()=>setTab("boost")}>Plan a promotion</Button></Panel> : <div className="space-y-4">
      <Panel className="space-y-3 border-white/10 bg-[#14141B] text-white"><div><p className="text-xs text-violet-300">STEP 1</p><h2 className="font-semibold">Choose content</h2></div>
        {loading?<p className="py-5 text-center text-sm text-white/45">Loading recent content…</p>:error?<p className="rounded-xl bg-rose-500/10 p-3 text-xs text-rose-200">{error}</p>:posts.length?<div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-2">{posts.map(p=><button key={p.id} type="button" onClick={()=>setSelectedId(p.id)} className={`w-28 shrink-0 rounded-xl border p-1.5 text-left ${selectedId===p.id?"border-violet-400 bg-violet-500/10":"border-white/10"}`}><div className="relative aspect-[4/5] overflow-hidden rounded-lg bg-gradient-to-br from-violet-900/70 to-cyan-900/60">{p.thumbnail_url||p.media_url?<img src={p.thumbnail_url||p.media_url||""} alt="" className="h-full w-full object-cover" onError={e=>{e.currentTarget.style.display="none";}}/>:<div className="grid h-full place-items-center text-white/70">{p.content_type==="reel"?<Play/>:p.content_type==="video"?<Video/>:<ImageIcon/>}</div>}<span className="absolute bottom-1 left-1 rounded bg-black/75 px-1.5 py-1 text-[9px]">{(p.view_count||0).toLocaleString("en-KE")} views</span></div><p className="mt-1 line-clamp-2 text-[10px] text-white/70">{p.caption||"Untitled content"}</p></button>)}</div>:<div className="rounded-xl border border-dashed border-white/10 p-5 text-center text-xs text-white/45">Your posts, Reels and videos will appear here after publishing.</div>}
        {selected&&<div className="rounded-xl bg-white/[.04] p-3"><p className="text-xs font-semibold">Selected content</p><p className="mt-1 line-clamp-2 text-sm">{selected.caption||"Untitled content"}</p><div className="mt-2 flex flex-wrap gap-3 text-[10px] text-white/55"><span className="flex items-center gap-1"><Eye className="h-3 w-3"/>{selected.view_count||0} views</span><span className="flex items-center gap-1"><Heart className="h-3 w-3"/>{selected.like_count||0} likes</span><span className="flex items-center gap-1"><MessageCircle className="h-3 w-3"/>{selected.comment_count||0} comments</span></div></div>}
      </Panel>
      <Panel className="space-y-3 border-white/10 bg-[#14141B] text-white"><div><p className="text-xs text-violet-300">STEP 2</p><h2 className="font-semibold">Promotion goal</h2></div><div className="grid grid-cols-2 gap-2">{goals.filter(g=>tab==="pin"?g.id==="pin":g.id!=="pin").map(g=><button key={g.id} type="button" onClick={()=>setGoal(g.id)} className={`rounded-xl border p-3 text-left text-xs ${goal===g.id?"border-violet-400 bg-violet-500/10 text-violet-200":"border-white/10 text-white/60"}`}>{g.label}</button>)}</div><div><p className="text-xs text-violet-300">STEP 3</p><h2 className="font-semibold">Audience & location</h2></div><p className="text-[10px] text-white/45">Interest/tag matching is applied to sponsored Reels. Location, age and gender are saved with the campaign but are not yet enforced because viewer profile attributes are not available in the feed.</p><div className="grid grid-cols-2 gap-3"><label className="min-w-0 text-xs text-white/65">Location<select className={field} value={location} onChange={e=>setLocation(e.target.value)}><option>Kenya</option><option>Nairobi</option><option>Machakos</option><option>Mombasa</option><option>All Kenya</option></select></label><label className="min-w-0 text-xs text-white/65">Age range<select className={field} value={age} onChange={e=>setAge(e.target.value)}><option>18+</option><option>18–24</option><option>25–34</option><option>35–44</option><option>45+</option></select></label><label className="min-w-0 text-xs text-white/65">Gender<select className={field} value={gender} onChange={e=>setGender(e.target.value)}><option value="all">All</option><option value="women">Women</option><option value="men">Men</option></select></label><label className="min-w-0 text-xs text-white/65">Interest / format<select className={field} value={interest} onChange={e=>setInterest(e.target.value)}><option value="all">All interests</option><option>Reels</option><option>Comedy / Stickman</option><option>Tech / Education</option><option>Local deals</option></select></label></div></Panel>
      <Panel className="space-y-3 border-white/10 bg-[#14141B] text-white"><div><p className="text-xs text-violet-300">STEP 4</p><h2 className="font-semibold">Daily budget & duration</h2><p className="mt-1 text-[11px] text-white/45">Choose how much to spend each day. Total campaign spend changes with duration.</p></div><div className="grid grid-cols-5 gap-2">{budgets.map(b=><button key={b} type="button" onClick={()=>setBudget(b)} className={`relative flex min-h-12 flex-col items-center justify-center rounded-xl border px-1 py-2 text-[11px] font-semibold ${budget===b?"border-violet-400 bg-violet-500/15 text-violet-200":"border-white/10 text-white/60"}`}><span>KES {b.toLocaleString("en-KE")}</span>{b===250&&days===3&&<span className="mt-1 rounded-full bg-emerald-400/15 px-1.5 py-0.5 text-[8px] font-bold text-emerald-300">Starter</span>}</button>)}</div><div className="grid grid-cols-4 gap-2">{durations.map(d=><button key={d} type="button" onClick={()=>setDays(d)} className={`flex min-h-14 flex-col items-center justify-center rounded-xl border px-1 py-2 text-[10px] ${days===d?"border-cyan-400 bg-cyan-500/10 text-cyan-200":"border-white/10 text-white/60"}`}><span className="text-xs font-semibold">{d}d</span><span className="mt-0.5">{fmtKES(budget*d)}</span></button>)}</div><div className="rounded-xl border border-white/10 bg-gradient-to-r from-violet-500/10 to-cyan-500/10 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-semibold text-white/75">Estimated campaign delivery</p><span className="rounded-full bg-violet-400/15 px-2.5 py-1 text-[11px] font-bold text-violet-200">Total spend: {fmtKES(totalBudget)}</span></div><div className="mt-3 grid grid-cols-2 gap-3"><div><p className="text-[10px] text-white/45">Daily budget</p><p className="text-lg font-bold">{fmtKES(budget)}</p></div><div><p className="text-[10px] text-white/45">Duration</p><p className="text-lg font-bold">{days} days</p></div><div><p className="text-[10px] text-white/45">Total campaign budget</p><p className="text-lg font-bold text-violet-200">{fmtKES(totalBudget)}</p></div><div><p className="text-[10px] text-white/45">Est. impressions (total)</p><p className="text-lg font-bold">{impressions.toLocaleString("en-KE")}</p></div><div><p className="text-[10px] text-white/45">Est. impressions / day</p><p className="text-base font-semibold">{dailyImpressions.toLocaleString("en-KE")}</p></div><div><p className="text-[10px] text-white/45">{selectedRate.outcome}</p><p className="text-base font-semibold">{expectedOutcome.toLocaleString("en-KE")}</p></div></div><p className="mt-3 text-[10px] leading-relaxed text-white/45">Planning assumptions: {fmtKES(selectedRate.cpm)} CPM for {goal === "views" ? "views" : goal === "profile" ? "profile visits" : goal === "messages" ? "messages" : "sponsored pins"}, adjusted for selected targeting. These are illustrative delivery estimates based on the campaign budget only, not historical Nexora results or a delivery guarantee. The 10% commission is charged separately.</p></div></Panel>
      <Panel className="space-y-3 border-white/10 bg-[#14141B] text-white"><div><p className="text-xs text-violet-300">STEP 5</p><h2 className="font-semibold">Payment & launch</h2></div><div className="grid grid-cols-2 gap-2">{[{id:"wallet",label:"Nexora Wallet"},{id:"mpesa",label:"M-Pesa / Paystack"}].map(p=><button key={p.id} type="button" onClick={()=>setPayment(p.id)} className={`rounded-xl border p-3 text-xs font-semibold ${payment===p.id?"border-violet-400 bg-violet-500/10 text-violet-200":"border-white/10 text-white/60"}`}>{p.label}</button>)}</div><div className="flex items-start gap-2 rounded-xl border border-amber-400/15 bg-amber-400/[.06] p-3"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-300"/><p className="text-[11px] leading-relaxed text-white/65">Review <Link to="/account-status" className="text-violet-200 underline">Account Health</Link> before promotion. Wallet launches reserve the full budget; delivery spends it gradually. Paystack campaigns activate only after server-side payment verification. Unspent wallet escrow is returned when cancelled. Direct Paystack refunds require gateway processing.</p></div><div className="rounded-xl border border-white/10 bg-white/[.03] p-3 text-xs"><div className="flex justify-between text-white/65"><span>Campaign budget</span><span>{fmtKES(totalBudget)}</span></div><div className="mt-1 flex justify-between text-white/65"><span>Nexora commission (10%)</span><span>{fmtKES(Math.round(totalBudget * 10) / 100)}</span></div><div className="mt-2 flex justify-between border-t border-white/10 pt-2 font-bold text-white"><span>Total to pay</span><span>{fmtKES(totalBudget + Math.round(totalBudget * 10) / 100)}</span></div></div><p className="text-xs text-white/55">Wallet available: {fmtKES(walletBalance)} · Commission is charged in addition to the campaign budget. Gateway fees, if any, are separate.</p><Button className="w-full" disabled={!selected || launching || (payment === "wallet" && walletBalance < totalBudget + Math.round(totalBudget * 10) / 100)} onClick={()=>void launchCampaign()}>{launching ? "Processing…" : payment === "wallet" ? `Launch from Wallet · ${fmtKES(totalBudget + Math.round(totalBudget * 10) / 100)}` : `Pay with Paystack · ${fmtKES(totalBudget + Math.round(totalBudget * 10) / 100)}`}</Button>{payment === "wallet" && walletBalance < totalBudget + Math.round(totalBudget * 10) / 100 && <p className="text-xs text-amber-300">Insufficient wallet balance for the budget plus 10% commission. Top up first or select Paystack checkout.</p>}</Panel>
    </div>}
    <p className="pb-4 text-center text-[10px] text-white/35">Campaign budgets are reserved securely. Impressions and spend shown here reflect recorded campaign delivery events; estimates above are planning assumptions only.</p>
  </main>;
}
