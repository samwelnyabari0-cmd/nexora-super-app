import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Eye, Heart, MessageCircle, Play, Video, Image as ImageIcon, Wallet, ShieldCheck, TrendingUp, Megaphone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/nexora/ui";
import { fmtKES } from "@/features/core/data";
import { sponsoredPinCost } from "@/features/live/logic";
import { useSession } from "@/lib/session";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/promote-content")({ head: () => ({ meta: [{ title: "Promote content — NEXORA" }, { name: "description", content: "Plan content boosts and sponsored pins on Nexora." }] }), component: PromoteContentPage });
type Post = { id: string; caption: string | null; content_type: string; view_count: number | null; like_count: number | null; comment_count: number | null; thumbnail_url: string | null; media_url: string | null };
type Tab = "boost" | "pin" | "campaigns";
const budgets = [250, 500, 1500, 5000];
const durations = [1, 3, 7, 14];
const field = "mt-1.5 w-full min-w-0 rounded-xl border border-white/10 bg-[#111119] px-3 py-3 text-sm text-white";
function PromoteContentPage() {
  const { user, ready } = useSession();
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
  const [budget, setBudget] = useState(500);
  const [days, setDays] = useState(3);
  const [payment, setPayment] = useState("wallet");
  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!ready) return;
      if (!user?.id) { setError("Sign in to choose your published content."); setLoading(false); return; }
      const { data, error: queryError } = await (supabase as any).from("user_media_posts").select("id,caption,content_type,view_count,like_count,comment_count,thumbnail_url,media_url").eq("user_id", user.id).order("created_at", { ascending: false }).limit(30);
      if (cancelled) return;
      if (queryError) setError("Could not load published content. Please try again.");
      else { const rows = (data ?? []) as Post[]; setPosts(rows); setSelectedId(rows[0]?.id ?? ""); }
      setLoading(false);
    }
    void load(); return () => { cancelled = true; };
  }, [ready, user?.id]);
  const selected = useMemo(() => posts.find(p => p.id === selectedId) ?? null, [posts, selectedId]);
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
  const pinEstimate = sponsoredPinCost(totalBudget, 150);
  const goals = [{ id: "views", label: "More views & reach" }, { id: "profile", label: "Profile visits & followers" }, { id: "messages", label: "Messages & enquiries" }, { id: "pin", label: "Sponsored pin visibility" }];
  return <main className="mx-auto w-full min-w-0 max-w-3xl space-y-4 overflow-x-clip px-3 pb-24 sm:px-4">
    <header className="flex items-center gap-3 pt-2"><Link to="/dashboard" aria-label="Back to Creator Dashboard" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/10 bg-[#14141B]"><ArrowLeft className="h-5 w-5"/></Link><div className="min-w-0 flex-1"><p className="text-[10px] font-semibold uppercase tracking-[.2em] text-violet-300">NEXORA · CREATOR GROWTH</p><h1 className="text-xl font-bold text-white">Promote content</h1><p className="text-xs text-white/50">Boost posts, pins & reach</p></div><Link to="/wallet" className="rounded-xl border border-white/10 p-2.5 text-violet-200"><Wallet className="h-4 w-4"/></Link></header>
    <section className="rounded-2xl border border-violet-400/20 bg-gradient-to-br from-[#25134b] via-[#151522] to-[#063c37] p-4 text-white"><div className="flex items-center justify-between gap-2"><div><p className="text-xs text-white/60">Promotion overview</p><h2 className="mt-1 text-lg font-bold">Your growth workspace</h2></div><span className="rounded-full bg-white/10 px-2 py-1 text-[10px]">Tracking not connected</span></div><div className="mt-4 grid grid-cols-2 gap-3"><div><p className="text-[10px] text-white/55">Active promotions</p><p className="text-2xl font-bold">—</p></div><div><p className="text-[10px] text-white/55">Verified spend</p><p className="text-2xl font-bold">—</p><p className="text-[10px] text-white/45">KES · unavailable</p></div></div><p className="mt-2 text-[11px] text-white/55">Live campaign totals will show when the campaign service is connected.</p></section>
    <div role="tablist" aria-label="Promotion tools" className="grid grid-cols-3 gap-1 rounded-2xl border border-white/10 bg-[#111119] p-1">{([{id:"boost",label:"Boost Post"},{id:"pin",label:"Sponsored Pin"},{id:"campaigns",label:"Campaigns"}] as const).map(t=><button key={t.id} type="button" role="tab" aria-selected={tab===t.id} onClick={()=>setTab(t.id)} className={`min-w-0 rounded-xl px-1 py-3 text-[11px] font-semibold sm:text-sm ${tab===t.id?"bg-gradient-to-r from-violet-600 to-indigo-600 text-white":"text-white/55"}`}>{t.label}</button>)}</div>
    {tab==="campaigns" ? <Panel className="space-y-3 border-white/10 bg-[#14141B] text-white"><div className="flex items-center gap-2"><TrendingUp className="h-5 w-5 text-violet-300"/><h2 className="font-semibold">Campaign performance</h2></div><div className="rounded-xl border border-dashed border-white/15 p-5 text-center"><Megaphone className="mx-auto h-7 w-7 text-white/30"/><p className="mt-2 text-sm font-semibold">No verified campaign records</p><p className="mt-1 text-xs text-white/45">Impressions, clicks, spend, progress and pause controls will appear once campaign tracking is connected.</p></div><Button className="w-full" onClick={()=>setTab("boost")}>Plan a promotion</Button></Panel> : <div className="space-y-4">
      <Panel className="space-y-3 border-white/10 bg-[#14141B] text-white"><div><p className="text-xs text-violet-300">STEP 1</p><h2 className="font-semibold">Choose content</h2></div>
        {loading?<p className="py-5 text-center text-sm text-white/45">Loading recent content…</p>:error?<p className="rounded-xl bg-rose-500/10 p-3 text-xs text-rose-200">{error}</p>:posts.length?<div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-2">{posts.map(p=><button key={p.id} type="button" onClick={()=>setSelectedId(p.id)} className={`w-28 shrink-0 rounded-xl border p-1.5 text-left ${selectedId===p.id?"border-violet-400 bg-violet-500/10":"border-white/10"}`}><div className="relative aspect-[4/5] overflow-hidden rounded-lg bg-gradient-to-br from-violet-900/70 to-cyan-900/60">{p.thumbnail_url||p.media_url?<img src={p.thumbnail_url||p.media_url||""} alt="" className="h-full w-full object-cover" onError={e=>{e.currentTarget.style.display="none";}}/>:<div className="grid h-full place-items-center text-white/70">{p.content_type==="reel"?<Play/>:p.content_type==="video"?<Video/>:<ImageIcon/>}</div>}<span className="absolute bottom-1 left-1 rounded bg-black/75 px-1.5 py-1 text-[9px]">{(p.view_count||0).toLocaleString("en-KE")} views</span></div><p className="mt-1 line-clamp-2 text-[10px] text-white/70">{p.caption||"Untitled content"}</p></button>)}</div>:<div className="rounded-xl border border-dashed border-white/10 p-5 text-center text-xs text-white/45">Your posts, Reels and videos will appear here after publishing.</div>}
        {selected&&<div className="rounded-xl bg-white/[.04] p-3"><p className="text-xs font-semibold">Selected content</p><p className="mt-1 line-clamp-2 text-sm">{selected.caption||"Untitled content"}</p><div className="mt-2 flex flex-wrap gap-3 text-[10px] text-white/55"><span className="flex items-center gap-1"><Eye className="h-3 w-3"/>{selected.view_count||0} views</span><span className="flex items-center gap-1"><Heart className="h-3 w-3"/>{selected.like_count||0} likes</span><span className="flex items-center gap-1"><MessageCircle className="h-3 w-3"/>{selected.comment_count||0} comments</span></div></div>}
      </Panel>
      <Panel className="space-y-3 border-white/10 bg-[#14141B] text-white"><div><p className="text-xs text-violet-300">STEP 2</p><h2 className="font-semibold">Promotion goal</h2></div><div className="grid grid-cols-2 gap-2">{goals.filter(g=>tab==="pin"?g.id==="pin":g.id!=="pin").map(g=><button key={g.id} type="button" onClick={()=>setGoal(g.id)} className={`rounded-xl border p-3 text-left text-xs ${goal===g.id?"border-violet-400 bg-violet-500/10 text-violet-200":"border-white/10 text-white/60"}`}>{g.label}</button>)}</div><div><p className="text-xs text-violet-300">STEP 3</p><h2 className="font-semibold">Audience & location</h2></div><div className="grid grid-cols-2 gap-3"><label className="min-w-0 text-xs text-white/65">Location<select className={field} value={location} onChange={e=>setLocation(e.target.value)}><option>Kenya</option><option>Nairobi</option><option>Machakos</option><option>Mombasa</option><option>All Kenya</option></select></label><label className="min-w-0 text-xs text-white/65">Age range<select className={field} value={age} onChange={e=>setAge(e.target.value)}><option>18+</option><option>18–24</option><option>25–34</option><option>35–44</option><option>45+</option></select></label><label className="min-w-0 text-xs text-white/65">Gender<select className={field} value={gender} onChange={e=>setGender(e.target.value)}><option value="all">All</option><option value="women">Women</option><option value="men">Men</option></select></label><label className="min-w-0 text-xs text-white/65">Interest / format<select className={field} value={interest} onChange={e=>setInterest(e.target.value)}><option value="all">All interests</option><option>Reels</option><option>Comedy / Stickman</option><option>Tech / Education</option><option>Local deals</option></select></label></div></Panel>
      <Panel className="space-y-3 border-white/10 bg-[#14141B] text-white"><div><p className="text-xs text-violet-300">STEP 4</p><h2 className="font-semibold">Daily budget & duration</h2><p className="mt-1 text-[11px] text-white/45">Choose how much to spend each day. Total campaign spend changes with duration.</p></div><div className="grid grid-cols-4 gap-2">{budgets.map(b=><button key={b} type="button" onClick={()=>setBudget(b)} className={`rounded-xl border px-1 py-2.5 text-xs font-semibold ${budget===b?"border-violet-400 bg-violet-500/15 text-violet-200":"border-white/10 text-white/60"}`}>KES {b.toLocaleString("en-KE")}</button>)}</div><div className="grid grid-cols-4 gap-2">{durations.map(d=><button key={d} type="button" onClick={()=>setDays(d)} className={`rounded-xl border py-2 text-xs ${days===d?"border-cyan-400 bg-cyan-500/10 text-cyan-200":"border-white/10 text-white/60"}`}>{d}d</button>)}</div><div className="rounded-xl border border-white/10 bg-gradient-to-r from-violet-500/10 to-cyan-500/10 p-3"><p className="text-xs font-semibold text-white/75">Estimated campaign delivery</p><div className="mt-3 grid grid-cols-2 gap-3"><div><p className="text-[10px] text-white/45">Daily budget</p><p className="text-lg font-bold">{fmtKES(budget)}</p></div><div><p className="text-[10px] text-white/45">Duration</p><p className="text-lg font-bold">{days} days</p></div><div><p className="text-[10px] text-white/45">Total campaign budget</p><p className="text-lg font-bold text-violet-200">{fmtKES(totalBudget)}</p></div><div><p className="text-[10px] text-white/45">Est. impressions (total)</p><p className="text-lg font-bold">{impressions.toLocaleString("en-KE")}</p></div><div><p className="text-[10px] text-white/45">Est. impressions / day</p><p className="text-base font-semibold">{dailyImpressions.toLocaleString("en-KE")}</p></div><div><p className="text-[10px] text-white/45">{selectedRate.outcome}</p><p className="text-base font-semibold">{expectedOutcome.toLocaleString("en-KE")}</p></div></div><p className="mt-3 text-[10px] leading-relaxed text-white/45">Planning assumptions: {fmtKES(selectedRate.cpm)} CPM for {goal === "views" ? "views" : goal === "profile" ? "profile visits" : goal === "messages" ? "messages" : "sponsored pins"}, adjusted for selected targeting. These are illustrative estimates, not historical Nexora campaign results or guaranteed delivery. No platform fee or payment is included.</p></div></Panel>
      <Panel className="space-y-3 border-white/10 bg-[#14141B] text-white"><div><p className="text-xs text-violet-300">STEP 5</p><h2 className="font-semibold">Payment & launch</h2></div><div className="grid grid-cols-2 gap-2">{[{id:"wallet",label:"Nexora Wallet"},{id:"mpesa",label:"M-Pesa / Paystack"}].map(p=><button key={p.id} type="button" onClick={()=>setPayment(p.id)} className={`rounded-xl border p-3 text-xs font-semibold ${payment===p.id?"border-violet-400 bg-violet-500/10 text-violet-200":"border-white/10 text-white/60"}`}>{p.label}</button>)}</div><div className="flex items-start gap-2 rounded-xl border border-amber-400/15 bg-amber-400/[.06] p-3"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-300"/><p className="text-[11px] leading-relaxed text-white/65">Review <Link to="/account-status" className="text-violet-200 underline">Account Health</Link> before promotion. Campaign approval, wallet debit and M-Pesa / Paystack checkout are not connected yet. No payment will be taken.</p></div><Button className="w-full" disabled={!selected} onClick={()=>toast.info("Promotion checkout is not active yet. Your plan has not been charged.")}>Launch promotion · {fmtKES(totalBudget)}</Button></Panel>
    </div>}
    <p className="pb-4 text-center text-[10px] text-white/35">TrustSpot local listing promotion and campaign reporting are not connected yet. Planning here does not create a campaign or charge your wallet.</p>
  </main>;
}
