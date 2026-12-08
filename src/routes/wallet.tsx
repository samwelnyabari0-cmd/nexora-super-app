import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowDownLeft, ArrowUpRight, Send, Globe, Wallet, Smartphone, Info,
  Megaphone, Crown, Repeat2, Tag, Gift, Heart, ChevronRight, CheckCircle2,
  Circle, LockKeyhole, Settings2, TrendingUp, ShieldCheck, Zap,
} from "lucide-react";
import { DemoBadge, PageHeader, Panel } from "@/components/nexora/ui";
import { PaystackTopUp } from "@/components/nexora/PaystackTopUp";
import { CreatorPayoutDestinationSettings } from "@/components/nexora/CreatorPayoutDestinationSettings";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";

export const Route = createFileRoute("/wallet")({
  head: () => ({
    meta: [
      { title: "Monetization & Payouts — NEXORA" },
      { name: "description", content: "Creator earnings, monetization programs and payout settings." },
    ],
  }),
  component: WalletPage,
});

const CURRENCIES = ["USD", "EUR", "GBP", "KES", "NGN", "ZAR"] as const;
const SYMBOLS: Record<(typeof CURRENCIES)[number], string> = { USD: "$", EUR: "€", GBP: "£", KES: "KSh", NGN: "₦", ZAR: "R" };
const formatCurrency = (amount: number, currency: (typeof CURRENCIES)[number]) => `${SYMBOLS[currency]} ${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const gatewayFor = (currency: (typeof CURRENCIES)[number]) => ["KES", "NGN", "ZAR"].includes(currency) ? "Paystack / Mobile Money" : "Coming soon — international cards";

type Tab = "active" | "programs" | "settings";

function WalletPage() {
  const { user } = useSession();
  const [tab, setTab] = useState<Tab>("active");
  const [currency, setCurrency] = useState<(typeof CURRENCIES)[number]>("KES");
  const [walletRows, setWalletRows] = useState<Array<{ id: string; kind: string; amount: number; label: string; created_at: string; currency: string }>>([]);
  const [creatorPayouts, setCreatorPayouts] = useState<Array<{ id: string; amount: number; fee: number; currency: string; payout_channel: string; destination_last4: string | null; status: string; created_at: string; completed_at: string | null; job_status: string | null }>>([]);
  const [creatorEarnings, setCreatorEarnings] = useState<Array<{ id: string; gross_amount_kes: number; platform_fee_kes: number; creator_amount_kes: number; created_at: string }>>([]);
  const [creatorHistoryError, setCreatorHistoryError] = useState("");
  const [creatorWallet, setCreatorWallet] = useState<{ available_balance: number; pending_balance: number; currency: string } | null>(null);
  const [payoutDestination, setPayoutDestination] = useState<{ provider: string; destination_last4: string | null; is_verified: boolean; is_default: boolean; provider_validation_status: string | null } | null>(null);
  const [earningsTotal, setEarningsTotal] = useState(0);
  const [subscriberCount, setSubscriberCount] = useState(0);
  const [applicationStatus, setApplicationStatus] = useState<string | null>(null);
  const [eligibility, setEligibility] = useState({ followers: 0, posts: 0, recentPosts: 0, accountDays: 0, creatorAccount: false });
  const [walletLoading, setWalletLoading] = useState(true);
  const [walletError, setWalletError] = useState("");
  const [to, setTo] = useState("");
  const [amt, setAmt] = useState("");
  const [note, setNote] = useState("");
  const [step, setStep] = useState<"form" | "confirm">("form");

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!user) { setWalletRows([]); setWalletLoading(false); return; }
      setWalletLoading(true);
      const [txns, creatorBalance, destination, earnings, subscriptions, application, profile, follows, posts, creatorPayoutHistory, creatorEarningsHistory] = await Promise.all([
        (supabase as any).from("wallet_txns").select("id,kind,amount,label,created_at,currency").eq("user_id", user.id).eq("status", "completed").not("verified_at", "is", null).order("created_at", { ascending: false }),
        (supabase as any).from("creator_wallets").select("available_balance,pending_balance,currency").eq("creator_id", user.id).maybeSingle(),
        (supabase as any).from("creator_payout_destinations").select("provider,destination_last4,is_verified,is_default,provider_validation_status").eq("creator_id", user.id).eq("is_default", true).maybeSingle(),
        (supabase as any).from("creator_earnings_ledger").select("creator_amount_kes").eq("creator_id", user.id),
        (supabase as any).from("creator_subscriptions").select("id").eq("creator_id", user.id).eq("status", "active"),
        (supabase as any).from("creator_monetization_applications").select("status").eq("creator_id", user.id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
        (supabase as any).from("profiles").select("account_type,created_at").eq("id", user.id).maybeSingle(),
        (supabase as any).from("user_follows").select("follower_id", { count: "exact", head: true }).eq("following_id", user.id),
        (supabase as any).from("posts").select("id,created_at,audience").eq("author_id", user.id),
        (supabase as any).from("creator_payouts").select("id,amount,fee,currency,payout_channel,destination_last4,status,created_at,completed_at,creator_payout_jobs(status)").eq("creator_id", user.id).order("created_at", { ascending: false }).limit(20),
        (supabase as any).from("creator_earnings_ledger").select("id,gross_amount_kes,platform_fee_kes,creator_amount_kes,created_at").eq("creator_id", user.id).order("created_at", { ascending: false }).limit(1000),
      ]);
      if (!active) return;
      if (creatorPayoutHistory.error || creatorEarningsHistory.error) {
        console.error("Could not load creator finance history:", creatorPayoutHistory.error?.message, creatorEarningsHistory.error?.message);
        setCreatorHistoryError("Some creator finance history could not be loaded. Refresh to try again.");
      } else {
        setCreatorHistoryError("");
        setCreatorPayouts((creatorPayoutHistory.data ?? []).map((row: any) => ({
          ...row, amount: Number(row.amount ?? 0), fee: Number(row.fee ?? 0),
          job_status: Array.isArray(row.creator_payout_jobs) ? row.creator_payout_jobs[0]?.status ?? null : row.creator_payout_jobs?.status ?? null,
        })));
        setCreatorEarnings((creatorEarningsHistory.data ?? []).map((row: any) => ({
          ...row, gross_amount_kes: Number(row.gross_amount_kes ?? 0),
          platform_fee_kes: Number(row.platform_fee_kes ?? 0), creator_amount_kes: Number(row.creator_amount_kes ?? 0),
        })));
      }
      if (txns.error) {
        console.error("Could not load verified wallet transactions:", txns.error.message);
        setWalletError("Could not load your verified wallet transactions. Please refresh.");
        setWalletRows([]);
      } else {
        setWalletError("");
        setWalletRows((txns.data ?? []).map((row: any) => ({ ...row, amount: Number(row.amount) })));
      }
      if (!creatorBalance.error && creatorBalance.data) setCreatorWallet({
        available_balance: Number(creatorBalance.data.available_balance ?? 0),
        pending_balance: Number(creatorBalance.data.pending_balance ?? 0),
        currency: creatorBalance.data.currency ?? "KES",
      });
      if (!destination.error) setPayoutDestination(destination.data ?? null);
      if (!earnings.error) setEarningsTotal((earnings.data ?? []).reduce((sum: number, row: any) => sum + Number(row.creator_amount_kes ?? 0), 0));
      if (!subscriptions.error) setSubscriberCount(subscriptions.data?.length ?? 0);
      if (!application.error) setApplicationStatus(application.data?.status ?? null);
      const publicPosts = (posts.data ?? []).filter((post: any) => post.audience !== "private");
      const recentPosts = publicPosts.filter((post: any) => Date.now() - new Date(post.created_at).getTime() <= 30 * 86400000).length;
      const accountDays = profile.data?.created_at ? Math.max(0, Math.floor((Date.now() - new Date(profile.data.created_at).getTime()) / 86400000)) : 0;
      setEligibility({
        followers: follows.count ?? 0,
        posts: publicPosts.length,
        recentPosts,
        accountDays,
        creatorAccount: profile.data?.account_type === "creator",
      });
      setWalletLoading(false);
    };
    void load();
    const refresh = () => void load();
    window.addEventListener("nexora:wallet-refresh", refresh);
    return () => { active = false; window.removeEventListener("nexora:wallet-refresh", refresh); };
  }, [user]);

  const balances = CURRENCIES.reduce((result, item) => {
    result[item] = walletRows.filter((row) => row.currency === item).reduce((total, row) => total + (row.kind === "in" ? row.amount : -row.amount), 0);
    return result;
  }, {} as Record<(typeof CURRENCIES)[number], number>);
  const liveBalance = currency === "KES" && creatorWallet ? creatorWallet.available_balance : balances[currency] ?? 0;
  const livePending = currency === "KES" ? creatorWallet?.pending_balance ?? 0 : 0;
  const liveTxns = walletRows.filter((row) => row.currency === currency);
  const creatorAnalytics = useMemo(() => {
    const now = Date.now();
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayStart = today.getTime();
    const weekStart = now - 7 * 86400000;
    const monthStart = now - 30 * 86400000;
    const sumSince = (start: number) => creatorEarnings.reduce((sum, row) => new Date(row.created_at).getTime() >= start ? sum + row.creator_amount_kes : sum, 0);
    const days = Array.from({ length: 7 }, (_, index) => {
      const date = new Date();
      date.setHours(0, 0, 0, 0);
      date.setDate(date.getDate() - (6 - index));
      const start = date.getTime();
      const end = start + 86400000;
      const amount = creatorEarnings.reduce((sum, row) => {
        const time = new Date(row.created_at).getTime();
        return time >= start && time < end ? sum + row.creator_amount_kes : sum;
      }, 0);
      return { label: date.toLocaleDateString(undefined, { weekday: "short" }), amount };
    });
    return { today: sumSince(todayStart), week: sumSince(weekStart), month: sumSince(monthStart), days, maxDay: Math.max(1, ...days.map((day) => day.amount)) };
  }, [creatorEarnings]);
  const n = Number(amt);
  const transferError = !to.trim() ? "Enter a recipient" : !(n > 0) ? "Enter an amount" : n > liveBalance ? "Insufficient verified balance" : "";
  const requirements = useMemo(() => [
    { label: "Creator account", done: eligibility.creatorAccount, detail: eligibility.creatorAccount ? "Creator profile selected" : "Switch your account type to Creator" },
    { label: "1,000 genuine followers", done: eligibility.followers >= 1000, detail: `${eligibility.followers.toLocaleString()} / 1,000 followers`, progress: Math.min(100, eligibility.followers / 10) },
    { label: "30-day account age", done: eligibility.accountDays >= 30, detail: `${eligibility.accountDays} / 30 days`, progress: Math.min(100, eligibility.accountDays / 0.3) },
    { label: "10 public posts", done: eligibility.posts >= 10, detail: `${eligibility.posts} / 10 posts`, progress: Math.min(100, eligibility.posts * 10) },
    { label: "3 posts in the last 30 days", done: eligibility.recentPosts >= 3, detail: `${eligibility.recentPosts} / 3 recent posts`, progress: Math.min(100, eligibility.recentPosts / 3 * 100) },
  ], [eligibility]);
  const completedRequirements = requirements.filter((item) => item.done).length;
  const applicationLabel = applicationStatus ? applicationStatus.replaceAll("_", " ") : "Not applied";

  return (
    <div className="mx-auto grid w-full min-w-0 max-w-5xl grid-cols-1 gap-5 overflow-x-clip">
      <PageHeader title="Nexora Wallet" action={<DemoBadge>Money & trust centre</DemoBadge>} />
      <section className="relative overflow-hidden rounded-3xl border border-emerald-300/20 bg-[radial-gradient(circle_at_90%_0%,rgba(16,185,129,.3),transparent_45%),linear-gradient(120deg,#111827,#071b1b_65%,#0b3029)] p-5 shadow-[0_16px_60px_rgba(0,0,0,.24)] sm:p-6">
        <div className="pointer-events-none absolute -right-8 -top-10 h-40 w-40 rounded-full bg-emerald-400/10 blur-3xl" />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="flex items-center gap-2 text-sm font-semibold text-emerald-100"><Wallet className="h-4 w-4" /> Payout Hub</p>
            <p className="mt-4 text-xs text-white/65">Available to withdraw · KES</p>
            <p className="mt-1 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">{walletLoading ? "Loading…" : formatCurrency(currency === "KES" ? liveBalance : balances[currency] ?? 0, currency)}</p>
            <p className="mt-2 text-xs text-white/60">{livePending > 0 ? `${formatCurrency(livePending, "KES")} pending settlement` : "Verified balance · updates after confirmed transactions"}</p>
          </div>
          <button type="button" onClick={() => setTab("settings")} className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 px-4 py-3 text-xs font-semibold text-white shadow-lg shadow-violet-950/40 transition hover:brightness-110">
            <Smartphone className="h-4 w-4" /> Withdraw to M-Pesa
          </button>
        </div>
        <div className="relative mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-white/10 pt-3 text-[11px] text-white/65">
          <span>Creator earnings: {formatCurrency(earningsTotal, "KES")}</span>
          <span>·</span><span>{payoutDestination?.is_verified ? `M-Pesa •••• ${payoutDestination.destination_last4 ?? "saved"} verified` : "Payout method not verified"}</span>
        </div>
      </section>

      <div className="grid grid-cols-3 rounded-2xl border border-white/10 bg-[#17171d] p-1">
        {([{ id: "active", label: "Active" }, { id: "programs", label: "Available Programs" }, { id: "settings", label: "Payout Settings" }] as const).map((item) => (
          <button key={item.id} type="button" onClick={() => setTab(item.id)} className={`min-w-0 rounded-xl px-2 py-3 text-[11px] font-semibold transition sm:text-sm ${tab === item.id ? "bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white shadow-md" : "text-white/65 hover:bg-white/5 hover:text-white"}`}>{item.label}</button>
        ))}
      </div>

      {tab === "active" && <div className="space-y-4">
        <div className="flex items-center justify-between"><p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Active & earning</p><span className="text-[11px] text-muted-foreground">Live account data</span></div>
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          <Panel className="border-emerald-400/30 bg-gradient-to-br from-emerald-500/10 to-transparent">
            <div className="flex items-start gap-3"><span className="rounded-xl bg-violet-500/15 p-2 text-violet-300"><Crown className="h-5 w-5" /></span><div className="min-w-0 flex-1"><div className="flex items-center justify-between gap-2"><p className="font-semibold">Creator subscriptions</p><span className="rounded-full bg-emerald-500/15 px-2 py-1 text-[10px] text-emerald-300">{subscriberCount} active</span></div><p className="mt-1 text-xs text-muted-foreground">Monthly supporter income from your subscriber community</p><p className="mt-3 text-xs font-medium text-emerald-300">{subscriberCount > 0 ? "Your subscriber community is active" : "No active subscribers yet"}</p></div></div>
          </Panel>
          <Panel>
            <div className="flex items-start gap-3"><span className="rounded-xl bg-sky-500/15 p-2 text-sky-300"><Megaphone className="h-5 w-5" /></span><div className="min-w-0 flex-1"><div className="flex items-center justify-between gap-2"><p className="font-semibold">Brand partnerships</p><span className="rounded-full bg-white/10 px-2 py-1 text-[10px] text-muted-foreground">Campaign hub</span></div><p className="mt-1 text-xs text-muted-foreground">Manage campaign opportunities, briefs and deliverables</p><a href="/profile-settings" className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-violet-300">Open Creator Studio <ChevronRight className="h-3 w-3" /></a></div></div>
          </Panel>
        </div>
        <p className="pt-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Wallet activity</p>
        <Panel className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold">Verified transactions</p><select aria-label="Wallet currency" value={currency} onChange={(event) => setCurrency(event.target.value as (typeof CURRENCIES)[number])} className="rounded-xl border bg-background px-3 py-2 text-xs">{CURRENCIES.map((item) => <option key={item} value={item}>{item}</option>)}</select></div>
          {walletError && <p role="alert" className="text-xs text-destructive">{walletError}</p>}
          {walletLoading && <p className="py-5 text-center text-sm text-muted-foreground">Loading verified transactions…</p>}
          {!walletLoading && liveTxns.length === 0 && <p className="py-5 text-center text-sm text-muted-foreground">No verified {currency} transactions yet.</p>}
          <ul className="divide-y divide-border">{liveTxns.slice(0, 8).map((t) => <li key={t.id} className="flex items-center gap-3 py-3"><span className={t.kind === "in" ? "rounded-full bg-emerald-500/15 p-2 text-emerald-400" : "rounded-full bg-muted p-2"}>{t.kind === "in" ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}</span><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{t.label}</p><p className="text-[11px] text-muted-foreground">{new Date(t.created_at).toLocaleString()}</p></div><p className={`text-right text-sm font-semibold ${t.kind === "in" ? "text-emerald-400" : ""}`}>{t.kind === "in" ? "+" : "−"}{formatCurrency(t.amount, currency)}</p></li>)}</ul>
        </Panel>
        <Panel className="space-y-4">
          <div><p className="font-semibold">Earnings analytics</p><p className="mt-1 text-xs text-muted-foreground">Creator net earnings from recorded ledger entries</p></div>
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-muted/50 p-3"><p className="text-[10px] text-muted-foreground">Today</p><p className="mt-1 text-sm font-semibold">{formatCurrency(creatorAnalytics.today, "KES")}</p></div>
            <div className="rounded-xl bg-muted/50 p-3"><p className="text-[10px] text-muted-foreground">7 days</p><p className="mt-1 text-sm font-semibold">{formatCurrency(creatorAnalytics.week, "KES")}</p></div>
            <div className="rounded-xl bg-muted/50 p-3"><p className="text-[10px] text-muted-foreground">30 days</p><p className="mt-1 text-sm font-semibold">{formatCurrency(creatorAnalytics.month, "KES")}</p></div>
          </div>
          <div className="pt-1"><p className="mb-3 text-xs font-medium text-muted-foreground">Daily net earnings · last 7 days</p><div className="grid grid-cols-7 items-end gap-2">{creatorAnalytics.days.map((day) => <div key={day.label} className="flex min-w-0 flex-col items-center gap-2"><div className="flex h-20 w-full items-end overflow-hidden rounded-md bg-muted/60"><div className="w-full rounded-t-sm bg-gradient-to-t from-emerald-600 to-emerald-300" style={{ height: day.amount > 0 ? `${Math.max(5, day.amount / creatorAnalytics.maxDay * 100)}%` : "2px" }} /></div><span className="text-[10px] text-muted-foreground">{day.label}</span></div>)}</div></div>
          <p className="text-[10px] text-muted-foreground">Based on the latest 1,000 ledger entries loaded for this account. This is historical reporting, not a forecast.</p>
        </Panel>
        <Panel className="space-y-4">
          <div><p className="font-semibold">Creator earnings history</p><p className="mt-1 text-xs text-muted-foreground">Verified creator share, platform fees and gross payment amounts.</p></div>
          {creatorHistoryError && <p role="alert" className="text-xs text-destructive">{creatorHistoryError}</p>}
          {creatorEarnings.length === 0 ? <p className="py-3 text-center text-xs text-muted-foreground">No verified creator earnings recorded yet.</p> : <ul className="divide-y divide-border">{creatorEarnings.map((row) => <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-3"><div className="min-w-0"><p className="text-sm font-medium">Creator revenue</p><p className="text-[11px] text-muted-foreground">{new Date(row.created_at).toLocaleString()}</p><p className="mt-1 text-[10px] text-muted-foreground">Gross {formatCurrency(row.gross_amount_kes, "KES")} · Fee {formatCurrency(row.platform_fee_kes, "KES")}</p></div><p className="text-sm font-semibold text-emerald-400">+{formatCurrency(row.creator_amount_kes, "KES")}</p></li>)}</ul>}
          <div className="border-t pt-3"><p className="font-semibold">Withdrawal requests</p><p className="mt-1 text-xs text-muted-foreground">Requests are reserved for review; no automatic transfer is currently enabled.</p>
            {creatorPayouts.length === 0 ? <p className="py-3 text-center text-xs text-muted-foreground">No withdrawal requests yet.</p> : <ul className="divide-y divide-border">{creatorPayouts.map((row) => <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-3"><div className="min-w-0"><p className="text-sm font-medium">{row.payout_channel} ·•••• {row.destination_last4 ?? "••••"}</p><p className="text-[11px] text-muted-foreground">{new Date(row.created_at).toLocaleString()} · {(row.job_status ?? row.status).replaceAll("_", " ")}</p></div><p className="text-sm font-semibold">{formatCurrency(row.amount, "KES")}</p></li>)}</ul>}
          </div>
        </Panel>
        <div className="grid gap-3 sm:grid-cols-2">
          <Panel className="min-w-0 overflow-hidden space-y-3"><p className="flex items-center gap-2 font-semibold"><TrendingUp className="h-4 w-4 text-emerald-400" /> Add funds</p><p className="text-xs text-muted-foreground">Top up your Nexora wallet using supported payment methods.</p><PaystackTopUp /></Panel>
          <Panel className="min-w-0 overflow-hidden space-y-3"><p className="flex items-center gap-2 font-semibold"><Send className="h-4 w-4 text-violet-300" /> Send money</p><input aria-label="Recipient" value={to} onChange={(e) => setTo(e.target.value)} placeholder="Recipient name or @handle" className="w-full rounded-xl border bg-background px-3 py-2 text-sm" /><input aria-label={`Amount in ${currency}`} inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^\d.]/g, ""))} placeholder={`Amount (${currency})`} className="w-full rounded-xl border bg-background px-3 py-2 text-sm" /><input aria-label="Note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" className="w-full rounded-xl border bg-background px-3 py-2 text-sm" />{amt && transferError && <p role="alert" className="text-xs text-destructive">{transferError}</p>}<button type="button" disabled className="w-full rounded-xl bg-brand py-2.5 text-sm font-semibold text-primary-foreground opacity-50" title="Transfers are not enabled for this wallet yet">Review transfer · coming soon</button></Panel>
        </div>
      </div>}

      {tab === "programs" && <div className="space-y-4">
        <div><p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Your monetization roadmap</p><p className="mt-1 text-sm text-muted-foreground">Progress is calculated from your account records. Verification and admin approval are checked separately.</p></div>
        <div className="space-y-3">
          <div><p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Monetization suite</p><p className="mt-1 text-sm text-muted-foreground">Creator earning options and fee tiers in one place.</p></div>
          <div className="space-y-2">
            {[
              { title: "Memberships", summary: "Monthly supporter plans · $2.99–$49.99", icon: Crown, href: "/subscriptions", action: "Open memberships", detail: "Subscription counts reflect active records. Plan pricing and creator enrolment remain subject to the existing subscription setup." },
              { title: "Tips & paid content", summary: "Supporter tips and paywalled posts or videos", icon: Heart, href: "/create", action: "Open publishing", detail: "Checkout and access controls must be enabled before charging supporters. These options are planned and are not currently accepting payments." },
              { title: "Advertising revenue", summary: "55% creator share target · eligibility review", icon: Megaphone, href: "", action: "", detail: "The 55% figure is a target, not a promise of earnings or an active ad payout. Ad revenue eligibility is assessed separately." },
            ].map((item) => <details key={item.title} className="group rounded-xl border bg-card px-3 py-2.5">
              <summary className="flex cursor-pointer list-none items-center gap-3 [&::-webkit-details-marker]:hidden">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-muted text-violet-300"><item.icon className="h-4 w-4" /></span>
                <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{item.title}</span><span className="block truncate text-[11px] text-muted-foreground">{item.summary}</span></span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
              </summary>
              <div className="ml-12 mt-2 space-y-2 border-t pt-2">
                <p className="text-xs leading-relaxed text-muted-foreground">{item.detail}</p>
                {item.href && <a href={item.href} className="inline-flex items-center gap-1 text-xs font-semibold text-violet-300">{item.action} <ChevronRight className="h-3 w-3" /></a>}
                {!item.href && <span className="inline-flex rounded-full bg-amber-500/10 px-2 py-1 text-[10px] font-semibold text-amber-300">Eligibility review required</span>}
              </div>
            </details>)}
            <details className="group rounded-xl border bg-card px-3 py-2.5">
              <summary className="flex cursor-pointer list-none items-center gap-3 [&::-webkit-details-marker]:hidden">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-yellow-500/10 text-yellow-300"><Zap className="h-4 w-4" /></span>
                <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">Ecosystem fee tiers</span><span className="block text-[11px] text-muted-foreground">Starter 15% · Catalyst 12% · Pro 8% · VIP 5%</span></span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
              </summary>
              <p className="ml-12 mt-2 border-t pt-2 text-xs text-muted-foreground">Applicable platform fee tier is confirmed by Nexora's monetization rules before settlement.</p>
            </details>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <details className="group rounded-xl border bg-card p-3">
            <summary className="flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-pink-500/10 text-pink-300"><Gift className="h-4 w-4" /></span>
              <span className="min-w-0 flex-1"><span className="block text-xs font-semibold">Nexora Gems</span><span className="text-[10px] text-muted-foreground">Coming soon</span></span>
              <ChevronRight className="h-3.5 w-3.5 text-muted-foreground transition-transform group-open:rotate-90" />
            </summary>
            <div className="mt-2 border-t pt-2 text-[11px] leading-relaxed text-muted-foreground">Gems balance is not enabled. Gifting awaits verified Paystack/M-Pesa funding and ledger integration. No money or Gems can be sent yet.</div>
          </details>
          <div className="rounded-xl border bg-card p-3">
            <div className="flex items-center gap-2"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-violet-500/10 text-violet-300"><LockKeyhole className="h-4 w-4" /></span><div className="min-w-0"><p className="text-xs font-semibold">Gifting status</p><p className="text-[10px] text-muted-foreground">Not enabled yet</p></div></div>
            <p className="mt-2 text-[10px] text-muted-foreground">Payments and transfers remain disabled pending verification.</p>
          </div>
        </div>
        <Panel className="space-y-3">
          <div className="flex items-center gap-2"><Gift className="h-5 w-5 text-pink-300"/><div><p className="font-semibold">Nexora Gems & gifting</p><p className="text-xs text-muted-foreground">Gems gifting is planned for verified Paystack or M-Pesa funding.</p></div></div>
          <div className="grid gap-2 sm:grid-cols-2"><div className="rounded-xl bg-muted/50 p-3"><p className="text-xs text-muted-foreground">Gems balance</p><p className="mt-1 text-lg font-semibold">Not enabled yet</p></div><div className="rounded-xl bg-muted/50 p-3"><p className="text-xs text-muted-foreground">Gift configuration</p><p className="mt-1 text-sm font-semibold">Awaiting verified payments integration</p></div></div>
          <p className="text-xs text-muted-foreground">Gifts, tips and Gems transfers are not accepting payments yet. No money or Gems can be sent from this panel until the verified payment and ledger flows are connected.</p>
          <button type="button" disabled className="w-full rounded-xl border px-3 py-2 text-xs font-semibold opacity-50" title="Gifting will be enabled after verified Paystack/M-Pesa integration">Configure gifts · coming soon</button>
        </Panel>
        <Panel className="space-y-3 border-violet-400/30">
          <div className="flex items-center justify-between gap-3"><div><p className="font-semibold">Creator subscription eligibility</p><p className="mt-0.5 text-[11px] text-muted-foreground">Application: <span className="capitalize text-foreground">{applicationLabel}</span></p></div><span className="rounded-full bg-violet-500/15 px-2.5 py-1 text-xs font-semibold text-violet-300">{completedRequirements}/5</span></div>
          <div className="h-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-500 transition-all" style={{ width: `${completedRequirements / 5 * 100}%` }} /></div>
          <div className="space-y-2">{requirements.map((item) => <div key={item.label} className="flex items-center gap-2.5">
            <span className={item.done ? "text-emerald-400" : "text-muted-foreground"}>{item.done ? <CheckCircle2 className="h-4 w-4" /> : <Circle className="h-4 w-4" />}</span>
            <div className="min-w-0 flex-1"><div className="flex items-center justify-between gap-2"><p className="text-xs font-medium">{item.label}</p><span className="shrink-0 text-[10px] text-muted-foreground">{item.done ? "Complete" : "In progress"}</span></div>{item.progress !== undefined && <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-500" style={{ width: `${item.progress}%` }} /></div>}{item.label === "Creator account" && <p className="text-[10px] text-muted-foreground">{item.detail}</p>}</div>
          </div>)}</div>
          <details className="rounded-lg bg-muted/50 px-3 py-2"><summary className="cursor-pointer text-xs font-semibold">Additional requirements</summary><p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">Final approval also requires age 18+, verified email and phone, completed identity and payout verification, and no active serious policy violations. These checks are not inferred from this progress meter.</p></details>
          <a href="/profile-settings" className="inline-flex items-center gap-1 text-xs font-semibold text-violet-300">Open creator settings <ChevronRight className="h-3 w-3" /></a>
        </Panel>
        <p className="pt-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">More ways to earn</p>
        <div className="grid grid-cols-2 gap-2">
          {[
            { title: "Affiliate & Store", desc: "Product commissions", icon: Tag },
            { title: "Badges", desc: "Live supporter recognition", icon: Heart },
            { title: "Creator Marketplace", desc: "Brand campaign discovery", icon: Repeat2 },
          ].map((item) => <div key={item.title} className="min-w-0 rounded-xl border bg-card p-3 opacity-85">
            <div className="flex items-center gap-2"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground"><item.icon className="h-4 w-4" /></span><span className="min-w-0 text-xs font-semibold leading-tight">{item.title}</span></div>
            <p className="mt-2 truncate text-[10px] text-muted-foreground">{item.desc}</p>
            <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-muted px-2 py-1 text-[9px] font-semibold text-muted-foreground"><LockKeyhole className="h-3 w-3" /> Not enabled yet</span>
          </div>)}
        </div>
      </div>}

      {tab === "settings" && <div className="space-y-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Payouts & identity safety</p>
        <CreatorPayoutDestinationSettings />
        <Panel className="space-y-3 border-amber-400/20">
          <p className="flex items-center gap-2 font-semibold"><ShieldCheck className="h-4 w-4 text-amber-300" /> KYC · identity verification</p>
          <p className="text-sm text-muted-foreground">Government-issued ID or passport verification is required before Tier A or Tier B cash withdrawals. Your identity review is handled in the secure verification centre.</p>
          <a href="/profile/verification" className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold hover:bg-muted"><ShieldCheck className="h-4 w-4" /> Open identity verification</a>
        </Panel>
        <Panel className="space-y-2"><p className="flex items-center gap-2 font-semibold"><Globe className="h-4 w-4 text-cyan-300" /> Wallet currency & settlement</p><select aria-label="Wallet currency" value={currency} onChange={(event) => setCurrency(event.target.value as (typeof CURRENCIES)[number])} className="w-full rounded-xl border bg-background px-3 py-2 text-sm">{CURRENCIES.map((item) => <option key={item} value={item}>{item}</option>)}</select><p className="text-xs text-muted-foreground">Gateway: {gatewayFor(currency)} · FX and provider fees are shown before any supported settlement.</p></Panel>
      </div>}
    </div>
  );
}
