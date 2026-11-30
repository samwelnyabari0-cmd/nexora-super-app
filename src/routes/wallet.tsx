import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowDownLeft, ArrowUpRight, Send, Globe, Wallet, Smartphone, Info,
  Megaphone, Crown, Repeat2, Tag, Gift, Heart, ChevronRight, CheckCircle2,
  Circle, LockKeyhole, Settings2, TrendingUp, ShieldCheck,
} from "lucide-react";
import { DemoBadge, PageHeader, Panel } from "@/components/nexora/ui";
import { PaystackTopUp } from "@/components/nexora/PaystackTopUp";
import { PromotionalBalanceTopUp } from "@/components/nexora/PromotionalBalanceTopUp";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";
import { requestPromotionWithdrawal } from "@/lib/promotion.functions";\nimport { startPayoutPhoneVerification, verifyPayoutPhoneOtp } from "@/lib/promotion-destination-otp.functions";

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
  const submitPromotionWithdrawal = useServerFn(requestPromotionWithdrawal);\n  const startOtp = useServerFn(startPayoutPhoneVerification);\n  const verifyOtp = useServerFn(verifyPayoutPhoneOtp);\n  const [otpPhone, setOtpPhone] = useState("");\n  const [otpCode, setOtpCode] = useState("");\n  const [otpSent, setOtpSent] = useState(false);\n  const [otpBusy, setOtpBusy] = useState(false);\n  const [otpStatus, setOtpStatus] = useState("");\n  const [otpError, setOtpError] = useState("");
  const [promotionEarnings, setPromotionEarnings] = useState(0);
  const [promotionDestinations, setPromotionDestinations] = useState<Array<{ id: string; method: "mpesa" | "bank"; display_label: string; destination_last4: string; verified_at: string | null }>>([]);
  const [withdrawalAmount, setWithdrawalAmount] = useState("500");
  const [withdrawalDestinationId, setWithdrawalDestinationId] = useState("");
  const [withdrawalQuote, setWithdrawalQuote] = useState<{ fee: number; net: number } | null>(null);
  const [withdrawalIdempotencyKey, setWithdrawalIdempotencyKey] = useState<string | null>(null);
  const [withdrawalBusy, setWithdrawalBusy] = useState(false);
  const [withdrawalMessage, setWithdrawalMessage] = useState("");
  const [withdrawalError, setWithdrawalError] = useState("");
  const [withdrawalHistory, setWithdrawalHistory] = useState<Array<{ id: string; requested_amount_minor: string; fee_amount_minor: string; payout_amount_minor: string; status: string; hold_reason: string | null; requested_at: string }>>([]);
  const [withdrawalReload, setWithdrawalReload] = useState(0);
  const [tab, setTab] = useState<Tab>("active");
  const [currency, setCurrency] = useState<(typeof CURRENCIES)[number]>("KES");
  const [walletRows, setWalletRows] = useState<Array<{ id: string; kind: string; amount: number; label: string; created_at: string; currency: string }>>([]);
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
    if (!user) {
      setPromotionEarnings(0);
      setPromotionDestinations([]);
      setWithdrawalDestinationId("");
      setWithdrawalHistory([]);
      return;
    }
    let active = true;
    void (async () => {
      const [walletResult, destinationsResult, historyResult] = await Promise.all([
        (supabase as any).from("promotion_wallet_accounts").select("withdrawable_earnings_minor").eq("user_id", user.id).maybeSingle(),
        (supabase as any).from("promotion_payout_destinations").select("id,method,display_label,destination_last4,verified_at").eq("user_id", user.id).eq("is_active", true).order("created_at", { ascending: false }),
        (supabase as any).from("promotion_withdrawal_requests").select("id,requested_amount_minor,fee_amount_minor,payout_amount_minor,status,hold_reason,requested_at").eq("user_id", user.id).order("requested_at", { ascending: false }).limit(10),
      ]);
      if (!active) return;
      if (!walletResult.error) setPromotionEarnings(Number(walletResult.data?.withdrawable_earnings_minor ?? 0));
      if (!destinationsResult.error) {
        const verified = (destinationsResult.data ?? []).filter((item: any) => Boolean(item.verified_at));
        setPromotionDestinations(verified);
        setWithdrawalDestinationId(verified[0]?.id || "");
      }
      if (!historyResult.error) setWithdrawalHistory(historyResult.data ?? []);
    })();
    return () => { active = false; };
  }, [user?.id, withdrawalReload]);

  async function quotePromotionWithdrawal() {
    setWithdrawalError("");
    setWithdrawalMessage("");
    setWithdrawalQuote(null);
    const amount = Number(withdrawalAmount);
    if (!withdrawalDestinationId || !Number.isFinite(amount) || amount < 500) {
      setWithdrawalError("Choose a verified payout destination and enter at least KES 500.");
      return;
    }
    const method = promotionDestinations.find((item) => item.id === withdrawalDestinationId)?.method;
    if (!method) { setWithdrawalError("The selected payout destination is unavailable."); return; }
    const { data, error } = await (supabase as any).rpc("quote_promotion_withdrawal_fee", {
      p_method: method, p_requested_amount_minor: Math.round(amount * 100),
    });
    if (error) { setWithdrawalError(error.message); return; }
    const quote = Array.isArray(data) ? data[0] : data;
    if (!quote) { setWithdrawalError("Could not calculate the payout fee."); return; }
    setWithdrawalQuote({ fee: Number(quote.fee_amount_minor), net: Number(quote.payout_amount_minor) });
  }

  async function submitWithdrawal() {
    if (!withdrawalQuote || !withdrawalDestinationId || withdrawalBusy) return;
    setWithdrawalBusy(true); setWithdrawalError(""); setWithdrawalMessage("");
    try {
      const idempotencyKey = withdrawalIdempotencyKey || crypto.randomUUID();
      setWithdrawalIdempotencyKey(idempotencyKey);
      const result = await submitPromotionWithdrawal({ data: { destinationId: withdrawalDestinationId, amountKes: Number(withdrawalAmount), idempotencyKey } });
      if (!result.success) throw new Error(result.error || "Could not submit withdrawal.");
      const status = result.result?.status === "held_for_review" ? "held for security review" : "submitted";
      setWithdrawalMessage("Withdrawal " + status + ". The requested amount has been reserved from Withdrawable Earnings.");
      setWithdrawalQuote(null);
      setWithdrawalIdempotencyKey(null);
      const [walletResult, historyResult] = await Promise.all([
        (supabase as any).from("promotion_wallet_accounts").select("withdrawable_earnings_minor").eq("user_id", user?.id).maybeSingle(),
        (supabase as any).from("promotion_withdrawal_requests").select("id,requested_amount_minor,fee_amount_minor,payout_amount_minor,status,hold_reason,requested_at").eq("user_id", user?.id).order("requested_at", { ascending: false }).limit(10),
      ]);
      setPromotionEarnings(Number(walletResult.data?.withdrawable_earnings_minor ?? 0));
      if (!historyResult.error) setWithdrawalHistory(historyResult.data ?? []);
    } catch (error) {
      setWithdrawalError(error instanceof Error ? error.message : "Could not submit withdrawal.");
    } finally { setWithdrawalBusy(false); }
  }

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!user) { setWalletRows([]); setWalletLoading(false); return; }
      setWalletLoading(true);
      const [txns, creatorBalance, destination, earnings, subscriptions, application, profile, follows, posts] = await Promise.all([
        (supabase as any).from("wallet_txns").select("id,kind,amount,label,created_at,currency").eq("user_id", user.id).eq("status", "completed").not("verified_at", "is", null).order("created_at", { ascending: false }),
        (supabase as any).from("creator_wallets").select("available_balance,pending_balance,currency").eq("creator_id", user.id).maybeSingle(),
        (supabase as any).from("creator_payout_destinations").select("provider,destination_last4,is_verified,is_default,provider_validation_status").eq("creator_id", user.id).eq("is_default", true).maybeSingle(),
        (supabase as any).from("creator_earnings_ledger").select("creator_amount_kes").eq("creator_id", user.id),
        (supabase as any).from("creator_subscriptions").select("id").eq("creator_id", user.id).eq("status", "active"),
        (supabase as any).from("creator_monetization_applications").select("status").eq("creator_id", user.id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
        (supabase as any).from("profiles").select("account_type,created_at").eq("id", user.id).maybeSingle(),
        (supabase as any).from("user_follows").select("follower_id", { count: "exact", head: true }).eq("following_id", user.id),
        (supabase as any).from("posts").select("id,created_at,audience").eq("author_id", user.id),
      ]);
      if (!active) return;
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
      <PageHeader title="Monetization & Payouts" action={<DemoBadge>Creator finance</DemoBadge>} />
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
        <div className="grid gap-3 sm:grid-cols-2">
          <Panel className="min-w-0 overflow-hidden space-y-3"><p className="flex items-center gap-2 font-semibold"><TrendingUp className="h-4 w-4 text-emerald-400" /> Add funds</p><p className="text-xs text-muted-foreground">Top up your Nexora wallet using supported payment methods.</p><PaystackTopUp /></Panel>
          <Panel className="min-w-0 overflow-hidden space-y-3"><p className="flex items-center gap-2 font-semibold"><Send className="h-4 w-4 text-violet-300" /> Send money</p><input aria-label="Recipient" value={to} onChange={(e) => setTo(e.target.value)} placeholder="Recipient name or @handle" className="w-full rounded-xl border bg-background px-3 py-2 text-sm" /><input aria-label={`Amount in ${currency}`} inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^\d.]/g, ""))} placeholder={`Amount (${currency})`} className="w-full rounded-xl border bg-background px-3 py-2 text-sm" /><input aria-label="Note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" className="w-full rounded-xl border bg-background px-3 py-2 text-sm" />{amt && transferError && <p role="alert" className="text-xs text-destructive">{transferError}</p>}<button type="button" disabled className="w-full rounded-xl bg-brand py-2.5 text-sm font-semibold text-primary-foreground opacity-50" title="Transfers are not enabled for this wallet yet">Review transfer · coming soon</button></Panel>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Panel className="space-y-2 border-emerald-400/20">
            <p className="font-semibold">Promotion funds are separate</p>
            <p className="text-xs text-muted-foreground">Your creator wallet and promotional funds are maintained in separate balances. Funding promotions does not increase your withdrawable creator earnings.</p>
          </Panel>
          <PromotionalBalanceTopUp />
        </div>
      </div>}

      {tab === "programs" && <div className="space-y-4">
        <div><p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Your monetization roadmap</p><p className="mt-1 text-sm text-muted-foreground">Progress is calculated from your account records. Verification and admin approval are checked separately.</p></div>
        <Panel className="space-y-4 border-violet-400/30">
          <div className="flex items-center justify-between gap-3"><div><p className="font-semibold">Creator subscription eligibility</p><p className="mt-1 text-xs text-muted-foreground">Application status: <span className="capitalize text-foreground">{applicationLabel}</span></p></div><span className="rounded-full bg-violet-500/15 px-3 py-1 text-xs font-semibold text-violet-300">{completedRequirements}/5</span></div>
          <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-500 transition-all" style={{ width: `${completedRequirements / 5 * 100}%` }} /></div>
          <div className="space-y-3">{requirements.map((item) => <div key={item.label} className="flex items-start gap-3"><span className={item.done ? "mt-0.5 text-emerald-400" : "mt-0.5 text-muted-foreground"}>{item.done ? <CheckCircle2 className="h-4 w-4" /> : <Circle className="h-4 w-4" />}</span><div className="min-w-0 flex-1"><div className="flex items-center justify-between gap-2"><p className="text-sm font-medium">{item.label}</p><span className="text-[11px] text-muted-foreground">{item.done ? "Complete" : "In progress"}</span></div><p className="mt-0.5 text-xs text-muted-foreground">{item.detail}</p>{item.progress !== undefined && <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-500" style={{ width: `${item.progress}%` }} /></div>}</div></div>)}</div>
          <p className="rounded-xl bg-muted/60 p-3 text-xs text-muted-foreground">Final approval also requires age 18+, verified email and phone, completed identity and payout verification, and no active serious policy violations. Those checks are not inferred from this progress meter.</p>
          <a href="/profile-settings" className="inline-flex items-center gap-1 text-sm font-semibold text-violet-300">Open creator settings <ChevronRight className="h-4 w-4" /></a>
        </Panel>
        <p className="pt-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">More ways to earn</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {[{ title: "Affiliate & Store", desc: "Earn commission when your audience buys tagged products", icon: Tag }, { title: "Virtual Gifts", desc: "Receive gifts during eligible Reels and Live experiences", icon: Gift }, { title: "Badges", desc: "Let supporters show appreciation during live broadcasts", icon: Heart }, { title: "Creator Marketplace", desc: "Get discovered by brands for campaign opportunities", icon: Repeat2 }].map((item) => <Panel key={item.title} className="flex items-start gap-3 opacity-80"><span className="rounded-xl bg-muted p-2 text-muted-foreground"><item.icon className="h-5 w-5" /></span><div className="min-w-0 flex-1"><p className="font-semibold">{item.title}</p><p className="mt-1 text-xs text-muted-foreground">{item.desc}</p><p className="mt-2 inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"><LockKeyhole className="h-3 w-3" /> Not enabled yet</p></div></Panel>)}
        </div>
      </div>}

      {tab === "settings" && <div className="space-y-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Payout preferences</p>
        <Panel className="space-y-4">
          <div className="space-y-3 rounded-xl border border-dashed p-3">\n            <p className="font-semibold">Add M-Pesa payout number</p><p className="text-xs text-muted-foreground">Verify your Kenyan mobile number with a one-time SMS code. Sandbox delivery may be simulated.</p>\n            <input value={otpPhone} onChange={(e)=>{setOtpPhone(e.target.value);setOtpSent(false);setOtpCode("");setOtpStatus("");setOtpError("");}} placeholder="07XXXXXXXX or +2547XXXXXXXX" inputMode="tel" className="w-full rounded-xl border bg-background px-3 py-2.5 text-sm" />\n            <button type="button" disabled={otpBusy||!otpPhone.trim()} onClick={()=>{setOtpBusy(true);setOtpError("");setOtpStatus("");void startOtp({data:{phone:otpPhone}}).then((res:any)=>{if(res?.success){setOtpSent(true);setOtpStatus("Verification code requested. Check your SMS or sandbox simulator.");}else setOtpError(res?.error||"Could not send code.");}).catch((e:any)=>setOtpError(e?.message||"Could not send code.")).finally(()=>setOtpBusy(false));}} className="w-full rounded-xl border px-3 py-2 text-sm font-semibold disabled:opacity-50">{otpBusy?"Sending…":"Send verification code"}</button>\n            {otpSent&&<div className="space-y-2"><input value={otpCode} onChange={(e)=>setOtpCode(e.target.value.replace(/\\D/g,"").slice(0,6))} inputMode="numeric" maxLength={6} placeholder="6-digit code" className="w-full rounded-xl border bg-background px-3 py-2.5 text-sm" /><button type="button" disabled={otpBusy||otpCode.length!==6} onClick={()=>{setOtpBusy(true);setOtpError("");setOtpStatus("");void verifyOtp({data:{phone:otpPhone,code:otpCode}}).then((res:any)=>{if(res?.success){setOtpStatus("M-Pesa destination verified and registered.");setOtpSent(false);setOtpPhone("");setOtpCode("");setWithdrawalReload((v)=>v+1);}else setOtpError(res?.error||"Verification failed.");}).catch((e:any)=>setOtpError(e?.message||"Verification failed.")).finally(()=>setOtpBusy(false));}} className="w-full rounded-xl bg-emerald-600 px-3 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{otpBusy?"Verifying…":"Verify and save number"}</button></div>}\n            {otpError&&<p role="alert" className="text-xs text-destructive">{otpError}</p>}{otpStatus&&<p role="status" className="text-xs text-emerald-300">{otpStatus}</p>}\n          </div>\n          <div className="flex items-start gap-3"><span className="rounded-xl bg-emerald-500/15 p-2 text-emerald-400"><Smartphone className="h-5 w-5" /></span><div className="min-w-0 flex-1"><p className="font-semibold">M-Pesa payout destination</p><p className="mt-1 text-xs text-muted-foreground">Your saved payout destination is masked for security.</p></div><span className={payoutDestination?.is_verified ? "rounded-full bg-emerald-500/15 px-2 py-1 text-[10px] text-emerald-300" : "rounded-full bg-amber-500/15 px-2 py-1 text-[10px] text-amber-300"}>{payoutDestination?.is_verified ? "Verified" : "Not verified"}</span></div>
          {payoutDestination ? <div className="rounded-xl border bg-muted/40 p-3"><p className="text-sm font-medium">{payoutDestination.provider} ·•••• {payoutDestination.destination_last4 ?? "••••"}</p><p className="mt-1 text-xs text-muted-foreground">Provider check: {payoutDestination.provider_validation_status ?? "Not available"}</p></div> : <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">No default payout destination found. Set up and verify your payout method in Creator Studio.</p>}
          <a href="/profile/verification" className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold hover:bg-muted"><ShieldCheck className="h-4 w-4" /> Manage verification</a>
          <a href="/profile" className="ml-2 inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold hover:bg-muted"><Settings2 className="h-4 w-4" /> Creator settings</a>
        </Panel>
        <Panel className="space-y-4 border-emerald-400/20">
          <div className="flex items-center justify-between gap-3">
            <div><p className="flex items-center gap-2 font-semibold"><Wallet className="h-4 w-4 text-emerald-300" /> Sponsored Pin Withdrawable Earnings</p><p className="mt-1 text-xs text-muted-foreground">Only approved promoter rewards are available here. Promotional Balance cannot be withdrawn.</p></div>
            <span className="text-right text-sm font-bold text-emerald-300">{formatCurrency(promotionEarnings / 100, "KES")}</span>
          </div>
          {promotionDestinations.length === 0 ? <div className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
            No verified Nexora payout destination is available yet. Destination enrollment and OTP verification are still being completed, so withdrawal requests remain unavailable until a secure destination is verified. Existing Creator Studio payout settings are separate and are not automatically trusted for Sponsored Pin rewards.
          </div> : <>
            <label className="block space-y-1 text-sm"><span className="font-medium">Verified payout destination</span>
              <select value={withdrawalDestinationId} onChange={(event) => { setWithdrawalDestinationId(event.target.value); setWithdrawalQuote(null); setWithdrawalIdempotencyKey(null); }} className="w-full rounded-xl border bg-background px-3 py-2.5">
                {promotionDestinations.map((item) => <option key={item.id} value={item.id}>{item.method.toUpperCase()} · {item.display_label} ·•••• {item.destination_last4}</option>)}
              </select>
            </label>
            <label className="block space-y-1 text-sm"><span className="font-medium">Amount to withdraw (KES)</span>
              <input inputMode="decimal" value={withdrawalAmount} onChange={(event) => { setWithdrawalAmount(event.target.value.replace(/[^0-9.]/g, "")); setWithdrawalQuote(null); setWithdrawalIdempotencyKey(null); }} className="w-full rounded-xl border bg-background px-3 py-2.5" placeholder="Minimum 500" />
            </label>
            <p className="text-xs text-muted-foreground">Minimum KES 500. The transfer fee is deducted from the amount you request, not added on top.</p>
            <button type="button" onClick={() => void quotePromotionWithdrawal()} className="w-full rounded-xl border px-4 py-2.5 text-sm font-semibold hover:bg-muted">Calculate fee and net payout</button>
            {withdrawalQuote && <div className="space-y-2 rounded-xl border border-emerald-400/30 bg-emerald-500/5 p-3 text-sm">
              <div className="flex justify-between"><span className="text-muted-foreground">Total deducted from earnings</span><strong>{formatCurrency(Number(withdrawalAmount), "KES")}</strong></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Transfer fee</span><strong>{formatCurrency(withdrawalQuote.fee / 100, "KES")}</strong></div>
              <div className="flex justify-between border-t pt-2"><span className="font-semibold">You receive</span><strong className="text-emerald-300">{formatCurrency(withdrawalQuote.net / 100, "KES")}</strong></div>
              <button type="button" disabled={withdrawalBusy || Math.round(Number(withdrawalAmount) * 100) > promotionEarnings} onClick={() => void submitWithdrawal()} className="w-full rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white disabled:opacity-50">{withdrawalBusy ? "Submitting…" : "Confirm withdrawal"}</button>
              {Math.round(Number(withdrawalAmount) * 100) > promotionEarnings && <p className="text-xs text-destructive">Your Withdrawable Earnings balance is too low for this request.</p>}
            </div>}
          </>}
          {withdrawalError && <p role="alert" className="text-xs text-destructive">{withdrawalError}</p>}
          {withdrawalMessage && <p role="status" className="text-xs text-emerald-300">{withdrawalMessage}</p>}
          <div className="border-t pt-3">
            <div className="mb-2 flex items-center justify-between"><p className="text-sm font-semibold">Recent withdrawal requests</p><button type="button" onClick={() => setWithdrawalReload((value) => value + 1)} className="text-xs font-semibold text-primary">Refresh wallet</button></div>
            {withdrawalHistory.length === 0 ? <p className="text-xs text-muted-foreground">No withdrawal requests yet.</p> : <ul className="divide-y divide-border">
              {withdrawalHistory.map((item) => <li key={item.id} className="space-y-1 py-3">
                <div className="flex items-center justify-between gap-3"><span className="text-xs text-muted-foreground">{new Date(item.requested_at).toLocaleString()}</span><span className="text-xs font-bold capitalize">{item.status.replaceAll("_", " ")}</span></div>
                <div className="flex flex-wrap justify-between gap-2 text-xs"><span>Deducted {formatCurrency(Number(item.requested_amount_minor) / 100, "KES")}</span><span>Fee {formatCurrency(Number(item.fee_amount_minor) / 100, "KES")}</span><strong className="text-emerald-300">Net {formatCurrency(Number(item.payout_amount_minor) / 100, "KES")}</strong></div>
                {item.hold_reason && <p className="text-[11px] text-amber-300">{item.hold_reason}</p>}
              </li>)}
            </ul>}
          </div>
          <p className="text-[11px] text-muted-foreground">Requests of KES 50,000 or more, or requests reaching the cumulative KES 100,000 review threshold, are held for additional checks. This screen does not send money directly; provider payout activation remains disabled until sandbox and compliance checks are complete.</p>
        </Panel>
        <Panel className="space-y-2"><p className="flex items-center gap-2 font-semibold"><Globe className="h-4 w-4 text-cyan-300" /> Wallet currency & settlement</p><select aria-label="Wallet currency" value={currency} onChange={(event) => setCurrency(event.target.value as (typeof CURRENCIES)[number])} className="w-full rounded-xl border bg-background px-3 py-2 text-sm">{CURRENCIES.map((item) => <option key={item} value={item}>{item}</option>)}</select><p className="text-xs text-muted-foreground">Gateway: {gatewayFor(currency)} · FX and provider fees are shown before any supported settlement.</p></Panel>
      </div>}
    </div>
  );
}
