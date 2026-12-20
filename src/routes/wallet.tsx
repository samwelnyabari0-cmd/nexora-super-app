import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowDownLeft, ArrowLeft, ArrowUpRight, Bell, ChartNoAxesColumnIncreasing,
  Check, ChevronDown, CircleDollarSign, Clock3, CreditCard, Gift, History,
  Home, LayoutGrid, Plus, Send, ShieldCheck, Smartphone, Sparkles, Wallet,
  X, Zap,
} from "lucide-react";
import { PaystackTopUp } from "@/components/nexora/PaystackTopUp";
import { CreatorPayoutDestinationSettings } from "@/components/nexora/CreatorPayoutDestinationSettings";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";

export const Route = createFileRoute("/wallet")({
  head: () => ({ meta: [
    { title: "NEXORA Wallet & Payout Hub" },
    { name: "description", content: "Wallet balance, creator earnings, payouts and transaction activity." },
  ] }),
  component: WalletPage,
});

const currencies = ["KES", "USD", "EUR", "GBP", "NGN", "ZAR"] as const;
type Currency = typeof currencies[number];
type Tab = "active" | "activity" | "analytics" | "send" | "programs";
type DemoEntry = { id: string; kind: "topup" | "earning" | "withdrawal" | "send"; amount: number; label: string; status: "completed" | "pending" | "cancelled"; reference: string; createdAt: string; recipient?: string };
const demoKey = "nexora.wallet.payout-hub.demo.v1";
const money = (amount: number, currency: Currency = "KES") => new Intl.NumberFormat("en-KE", { style: "currency", currency, maximumFractionDigits: 2 }).format(amount);
const readDemo = (): DemoEntry[] => {
  try { const raw = localStorage.getItem(demoKey); return raw ? JSON.parse(raw) as DemoEntry[] : []; } catch { return []; }
};
const id = () => `demo_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

function WalletPage() {
  const { user } = useSession();
  const [tab, setTab] = useState<Tab>("active");
  const [currency, setCurrency] = useState<Currency>("KES");
  const [loading, setLoading] = useState(true);
  const [walletRows, setWalletRows] = useState<Array<{ id: string; kind: string; amount: number; label: string; created_at: string; currency: string }>>([]);
  const [creatorBalance, setCreatorBalance] = useState({ available: 0, pending: 0 });
  const [earnings, setEarnings] = useState<Array<{ id: string; creator_amount_kes: number; created_at: string }>>([]);
  const [destination, setDestination] = useState<{ destination_last4: string | null; is_verified: boolean } | null>(null);
  const [demo, setDemo] = useState<DemoEntry[]>([]);
  const [toast, setToast] = useState("");
  const [sheet, setSheet] = useState(false);
  const [modal, setModal] = useState<"send" | "withdraw" | "topup" | null>(null);
  const [amount, setAmount] = useState("");
  const [recipient, setRecipient] = useState("");
  const [note, setNote] = useState("");
  const [reference, setReference] = useState("");
  const [filter, setFilter] = useState<"all" | "in" | "out">("all");

  useEffect(() => { setDemo(readDemo()); }, []);
  const persistDemo = (next: DemoEntry[]) => { setDemo(next); localStorage.setItem(demoKey, JSON.stringify(next)); };
  const notify = (message: string) => { setToast(message); window.setTimeout(() => setToast(""), 2600); };

  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (!user) { setWalletRows([]); setLoading(false); return; }
      setLoading(true);
      const [tx, balance, earningRows, payout] = await Promise.all([
        (supabase as any).from("wallet_txns").select("id,kind,amount,label,created_at,currency").eq("user_id", user.id).eq("status", "completed").not("verified_at", "is", null).order("created_at", { ascending: false }).limit(200),
        (supabase as any).from("creator_wallets").select("available_balance,pending_balance").eq("creator_id", user.id).maybeSingle(),
        (supabase as any).from("creator_earnings_ledger").select("id,creator_amount_kes,created_at").eq("creator_id", user.id).order("created_at", { ascending: false }).limit(1000),
        (supabase as any).from("creator_payout_destinations").select("destination_last4,is_verified").eq("creator_id", user.id).eq("is_default", true).maybeSingle(),
      ]);
      if (!alive) return;
      setWalletRows(tx.error ? [] : (tx.data ?? []).map((r: any) => ({ ...r, amount: Number(r.amount ?? 0) })));
      setCreatorBalance({ available: Number(balance.data?.available_balance ?? 0), pending: Number(balance.data?.pending_balance ?? 0) });
      setEarnings((earningRows.data ?? []).map((r: any) => ({ ...r, creator_amount_kes: Number(r.creator_amount_kes ?? 0) })));
      setDestination(payout.data ?? null);
      setLoading(false);
    };
    void load();
    const refresh = () => void load();
    window.addEventListener("nexora:wallet-refresh", refresh);
    return () => { alive = false; window.removeEventListener("nexora:wallet-refresh", refresh); };
  }, [user]);

  const realBalance = currency === "KES" ? creatorBalance.available : walletRows.filter(r => r.currency === currency).reduce((s, r) => s + (r.kind === "in" ? r.amount : -r.amount), 0);
  const realPending = currency === "KES" ? creatorBalance.pending : 0;
  const demoNet = demo.filter(x => x.status !== "cancelled").reduce((s, x) => s + (x.kind === "topup" || x.kind === "earning" ? (x.status === "completed" ? x.amount : 0) : -x.amount), 0);
  const totalBalance = realBalance + (currency === "KES" ? demoNet : 0);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const chart = useMemo(() => Array.from({ length: 7 }, (_, i) => {
    const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (6 - i));
    const end = d.getTime() + 86400000;
    const live = earnings.filter(x => new Date(x.created_at).getTime() >= d.getTime() && new Date(x.created_at).getTime() < end).reduce((s, x) => s + x.creator_amount_kes, 0);
    const sample = demo.filter(x => x.kind === "earning" && x.status === "completed" && new Date(x.createdAt).getTime() >= d.getTime() && new Date(x.createdAt).getTime() < end).reduce((s, x) => s + x.amount, 0);
    return { day: d.toLocaleDateString("en", { weekday: "short" }), value: live + sample };
  }), [earnings, demo]);
  const maxChart = Math.max(1, ...chart.map(x => x.value));
  const allActivity = [
    ...walletRows.filter(r => r.currency === currency).map(r => ({ id: r.id, label: r.label, amount: r.amount, kind: r.kind === "in" ? "in" : "out", status: "verified", date: r.created_at, demo: false })),
    ...demo.map(r => ({ id: r.id, label: r.label, amount: r.amount, kind: r.kind === "topup" || r.kind === "earning" ? "in" : "out", status: r.status, date: r.createdAt, demo: true })),
  ].filter(r => filter === "all" || (filter === "in" ? r.kind === "in" : r.kind === "out")).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const addDemo = (entry: Omit<DemoEntry, "id" | "createdAt">) => {
    const next = [{ ...entry, id: id(), createdAt: new Date().toISOString() }, ...demo];
    persistDemo(next);
  };
  const submitDemoTopup = () => {
    const value = Number(amount);
    if (!(value >= 10)) return notify("Enter at least KES 10.");
    const ref = reference.trim() || `NEX-DEMO-${Date.now().toString().slice(-8)}`;
    addDemo({ kind: "topup", amount: value, label: "Simulated Paystack top-up", status: "pending", reference: ref });
    setModal(null); setAmount(""); setReference(""); notify("Demo top-up created. Verify its demo reference in Activity.");
  };
  const verifyDemoTopup = (entry: DemoEntry) => {
    if (entry.status !== "pending" || entry.kind !== "topup") return;
    persistDemo(demo.map(x => x.id === entry.id ? { ...x, status: "completed" } : x));
    notify("Demo reference verified. Demo balance updated; no real payment was made.");
  };
  const submitDemoWithdraw = () => {
    const value = Number(amount);
    if (!(value >= 1000)) return notify("Demo M-Pesa withdrawals start at KES 1,000.");
    if (value > Math.max(0, realBalance + demoNet)) return notify("Insufficient combined displayed balance.");
    if (!destination?.is_verified) return notify("Verify your real M-Pesa payout destination in settings first. Demo requests remain separate.");
    addDemo({ kind: "withdrawal", amount: value, label: "Demo M-Pesa withdrawal request", status: "pending", reference: `MPESA-DEMO-${Date.now()}` });
    setModal(null); setAmount(""); notify("Demo withdrawal request saved locally for review.");
  };
  const cancelDemo = (entry: DemoEntry) => {
    if (entry.status !== "pending") return;
    persistDemo(demo.map(x => x.id === entry.id ? { ...x, status: "cancelled" } : x));
    notify("Demo request cancelled. Any demo reservation is released.");
  };
  const approveDemo = (entry: DemoEntry) => {
    if (entry.status !== "pending") return;
    persistDemo(demo.map(x => x.id === entry.id ? { ...x, status: "completed" } : x));
    notify("Demo request marked approved locally. No money was transferred.");
  };
  const submitSendReview = () => {
    const value = Number(amount);
    if (!recipient.trim() || !(value > 0)) return notify("Enter a recipient and valid amount.");
    setModal(null); setAmount(""); setRecipient(""); setNote("");
    notify("Transfer review created. Real P2P transfers are not enabled; no money was sent.");
  };
  const openModal = (which: "send" | "withdraw" | "topup") => { setAmount(""); setRecipient(""); setNote(""); setReference(""); setModal(which); };

  const tabs: { id: Tab; label: string }[] = [
    { id: "active", label: "Active" }, { id: "activity", label: "Activity" },
    { id: "analytics", label: "Analytics" }, { id: "send", label: "Pay & Send" },
    { id: "programs", label: "Programs" },
  ];

  return <div className="wallet-stage">
    <div className="wallet-shell">
      <header className="wallet-topbar">
        <Link to="/hub" className="wallet-back"><ArrowLeft size={16} /> Tools &amp; Services</Link>
        <div className="wallet-top-actions"><span className="wallet-online"><i /> Secure</span><span className="wallet-live">LIVE</span><Link to="/notifications" aria-label="Notifications" className="wallet-icon"><Bell size={17}/></Link></div>
      </header>

      <section className="wallet-hero">
        <div className="wallet-title-line"><div><p className="wallet-eyebrow">NEXORA FINANCE</p><h1>Wallet &amp; Payout Hub</h1></div><span className="wallet-trust"><ShieldCheck size={13}/> Protected</span></div>
        <div className="wallet-payout-card">
          <div className="wallet-payout-top"><span><Wallet size={15}/> Available balance</span><span className="wallet-currency-tag">{currency}</span></div>
          <p className="wallet-balance">{loading ? "Loading…" : money(totalBalance, currency)}</p>
          <p className="wallet-balance-caption">Verified wallet balance{currency === "KES" && demoNet !== 0 ? " + separate demo balance" : ""}</p>
          <button className="wallet-mpesa-button" onClick={() => openModal("withdraw")}><Smartphone size={16}/> Withdraw to M-Pesa</button>
          <div className="wallet-payout-foot"><span>Pending settlement: {money(realPending, "KES")}</span><button onClick={() => setTab("programs")}>Earnings &amp; programs ↗</button></div>
        </div>
        <div className="wallet-hero-meta"><span>Creator earnings <b>{money(earnings.reduce((s, r) => s + r.creator_amount_kes, 0), "KES")}</b></span><span className={destination?.is_verified ? "wallet-verified" : "wallet-unverified"}>{destination?.is_verified ? "M-Pesa verified" : "M-Pesa verification needed"}</span></div>
      </section>

      <nav className="wallet-tabs" aria-label="Wallet sections">{tabs.map(t => <button key={t.id} onClick={() => setTab(t.id)} className={tab === t.id ? "active" : ""}>{t.label}</button>)}</nav>

      <main className="wallet-viewport">
        {tab === "active" && <section className="wallet-panel wallet-scroll">
          <div className="wallet-section-head"><span>ACTIVE &amp; EARNING</span><span>Account overview</span></div>
          <div className="wallet-feature emerald">
            <div className="wallet-feature-row"><span className="wallet-feature-icon violet"><Sparkles size={18}/></span><div className="wallet-feature-copy"><b>Creator earnings</b><p>Recorded net earnings from your creator ledger.</p></div><span className="wallet-status">LIVE DATA</span></div>
            <div className="wallet-kpis"><div><small>Available</small><b>{money(creatorBalance.available)}</b></div><div><small>Pending</small><b>{money(creatorBalance.pending)}</b></div><div><small>7-day total</small><b>{money(chart.reduce((s, x) => s + x.value, 0))}</b></div></div>
          </div>
          <div className="wallet-feature">
            <div className="wallet-feature-row"><span className="wallet-feature-icon cyan"><CreditCard size={18}/></span><div className="wallet-feature-copy"><b>Payment methods</b><p>Paystack top-ups and verified M-Pesa payout destination.</p></div><span className="wallet-pill">{destination?.is_verified ? "Verified" : "Review"}</span></div>
            <div className="wallet-inline-actions"><button onClick={() => openModal("topup")}>Demo top-up</button><button onClick={() => setTab("programs")}>Manage payouts</button></div>
          </div>
          <div className="wallet-section-head"><span>QUICK STATS</span><span>Verified records</span></div>
          <div className="wallet-kpis"><div><small>Transactions</small><b>{walletRows.length}</b></div><div><small>Demo entries</small><b>{demo.length}</b></div><div><small>Creator days</small><b>{earnings.length}</b></div></div>
          <div className="wallet-feature">
            <div className="wallet-feature-row"><span className="wallet-feature-icon emerald"><History size={18}/></span><div className="wallet-feature-copy"><b>Recent activity</b><p>Latest verified wallet and clearly marked demo entries.</p></div><button className="wallet-text-button" onClick={() => setTab("activity")}>View all</button></div>
            {allActivity.slice(0, 3).map(row => <div className="wallet-ledger-row" key={row.id}><span className="wallet-ledger-icon">{row.kind === "in" ? <ArrowDownLeft size={16}/> : <ArrowUpRight size={16}/>}</span><div className="wallet-ledger-copy"><b>{row.label}</b><small>{new Date(row.date).toLocaleString()} {row.demo ? "· DEMO" : "· VERIFIED"}</small></div><strong className={row.kind === "in" ? "positive" : "negative"}>{row.kind === "in" ? "+" : "−"}{money(row.amount, currency)}</strong></div>)}
          </div>
          <div className="wallet-disclaimer">Demo actions are stored only on this device and never change your real Supabase wallet.</div>
        </section>}

        {tab === "activity" && <section className="wallet-panel wallet-scroll">
          <div className="wallet-section-head"><span>TRANSACTION LEDGER</span><span>{allActivity.length} records</span></div>
          <div className="wallet-activity-controls"><div className="wallet-chip-row">{(["all", "in", "out"] as const).map(f => <button className={filter === f ? "active" : ""} key={f} onClick={() => setFilter(f)}>{f === "all" ? "All" : f === "in" ? "Money in" : "Money out"}</button>)}</div><select className="wallet-currency-select" value={currency} onChange={e => setCurrency(e.target.value as Currency)}>{currencies.map(c => <option key={c}>{c}</option>)}</select></div>
          <div className="wallet-ledger-box">{allActivity.length === 0 ? <p className="wallet-empty">No activity for this filter yet.</p> : allActivity.map(row => <div className="wallet-ledger-row" key={row.id}><span className="wallet-ledger-icon">{row.kind === "in" ? <ArrowDownLeft size={16}/> : <ArrowUpRight size={16}/>}</span><div className="wallet-ledger-copy"><b>{row.label}</b><small>{new Date(row.date).toLocaleString()} · {row.demo ? "DEMO" : "VERIFIED"}</small><small className="wallet-ledger-status">{row.status}</small></div><div className="wallet-ledger-right"><strong className={row.kind === "in" ? "positive" : "negative"}>{row.kind === "in" ? "+" : "−"}{money(row.amount, currency)}</strong>{row.demo && row.status === "pending" && <div className="wallet-row-actions">{row.label.includes("Paystack") ? <button onClick={() => verifyDemoTopup(demo.find(x => x.id === row.id)!)}>Verify ref</button> : <><button onClick={() => approveDemo(demo.find(x => x.id === row.id)!)}>Approve</button><button onClick={() => cancelDemo(demo.find(x => x.id === row.id)!)}>Cancel</button></>}</div>}</div></div>)}</div>
          <div className="wallet-disclaimer">Paystack production payments are verified by the server. The demo reference verifier only changes demo records saved in localStorage.</div>
        </section>}

        {tab === "analytics" && <section className="wallet-panel wallet-scroll">
          <div className="wallet-section-head"><span>EARNINGS ANALYTICS</span><span>Last 7 days</span></div>
          <div className="wallet-chart-card"><div><b>Daily creator earnings</b><p>Verified ledger + demo earnings shown separately in this chart.</p></div><div className="wallet-chart-bars">{chart.map(d => <div className="wallet-bar-col" key={d.day}><div className="wallet-bar-track"><div className="wallet-bar-fill" style={{ height: `${d.value > 0 ? Math.max(4, d.value / maxChart * 100) : 2}%` }}/></div><span>{d.day}</span></div>)}</div><div className="wallet-kpis"><div><small>Today</small><b>{money(chart[6].value)}</b></div><div><small>7 days</small><b>{money(chart.reduce((s, x) => s + x.value, 0))}</b></div><div><small>30 days</small><b>{money(earnings.filter(x => new Date(x.created_at).getTime() >= Date.now() - 30 * 86400000).reduce((s, x) => s + x.creator_amount_kes, 0))}</b></div></div></div>
          <div className="wallet-feature"><b>Creator earnings history</b>{earnings.length === 0 ? <p className="wallet-empty">No verified creator earnings recorded yet.</p> : earnings.slice(0, 50).map(r => <div className="wallet-ledger-row" key={r.id}><span className="wallet-ledger-icon"><Zap size={16}/></span><div className="wallet-ledger-copy"><b>Creator revenue</b><small>{new Date(r.created_at).toLocaleString()}</small></div><strong className="positive">+{money(r.creator_amount_kes)}</strong></div>)}</div>
        </section>}

        {tab === "send" && <section className="wallet-panel wallet-scroll">
          <div className="wallet-section-head"><span>PAY &amp; SEND</span><span>Payment tools</span></div>
          <div className="wallet-feature"><div className="wallet-feature-row"><span className="wallet-feature-icon violet"><CreditCard size={18}/></span><div className="wallet-feature-copy"><b>Top up wallet</b><p>Real Paystack checkout with server-side reference verification.</p></div><span className="wallet-pill">LIVE</span></div><PaystackTopUp /></div>
          <div className="wallet-feature"><div className="wallet-feature-row"><span className="wallet-feature-icon cyan"><Send size={18}/></span><div className="wallet-feature-copy"><b>Send money</b><p>Review a transfer draft. Real P2P settlement is not enabled yet.</p></div></div><button className="wallet-gradient-button" onClick={() => openModal("send")}>Review a transfer <ArrowUpRight size={15}/></button></div>
          <div className="wallet-feature"><div className="wallet-feature-row"><span className="wallet-feature-icon emerald"><Smartphone size={18}/></span><div className="wallet-feature-copy"><b>M-Pesa payout settings</b><p>Securely manage and verify your payout number.</p></div></div><CreatorPayoutDestinationSettings /></div>
        </section>}

        {tab === "programs" && <section className="wallet-panel wallet-scroll">
          <div className="wallet-section-head"><span>PROGRAMS &amp; PAYOUTS</span><span>Creator tools</span></div>
          <div className="wallet-feature emerald"><div className="wallet-feature-row"><span className="wallet-feature-icon emerald"><CircleDollarSign size={18}/></span><div className="wallet-feature-copy"><b>Creator payout destination</b><p>Withdrawals require a verified M-Pesa destination and identity checks.</p></div></div><CreatorPayoutDestinationSettings /></div>
          <div className="wallet-feature"><div className="wallet-feature-row"><span className="wallet-feature-icon violet"><Gift size={18}/></span><div className="wallet-feature-copy"><b>Creator subscriptions</b><p>Monthly supporter income and membership tools.</p></div></div><Link to="/subscriptions" className="wallet-link-button">Open memberships ↗</Link></div>
          <div className="wallet-feature"><div className="wallet-feature-row"><span className="wallet-feature-icon cyan"><Sparkles size={18}/></span><div className="wallet-feature-copy"><b>Brand partnerships</b><p>Campaign opportunities, briefs and creator deliverables.</p></div></div><Link to="/creator-marketplace" className="wallet-link-button">Creator marketplace ↗</Link></div>
          <div className="wallet-feature"><div className="wallet-feature-row"><span className="wallet-feature-icon amber"><ShieldCheck size={18}/></span><div className="wallet-feature-copy"><b>Identity verification</b><p>KYC is required before eligible cash withdrawals.</p></div></div><Link to="/profile/verification" className="wallet-link-button">Open verification centre ↗</Link></div>
        </section>}
      </main>

      <nav className="wallet-bottom-nav" aria-label="Nexora navigation">
        <Link to="/" className="wallet-bottom-item"><Home size={18}/><span>Home</span></Link>
        <Link to="/explore" className="wallet-bottom-item"><Sparkles size={18}/><span>Explore</span></Link>
        <Link to="/messages" className="wallet-bottom-item"><Send size={18}/><span>Messages</span></Link>
        <button className="wallet-fab" onClick={() => setSheet(true)} aria-label="Quick actions"><Plus size={22}/></button>
        <Link to="/reels" className="wallet-bottom-item"><ChartNoAxesColumnIncreasing size={18}/><span>Reels</span></Link>
        <Link to="/hub" className="wallet-bottom-item"><LayoutGrid size={18}/><span>Hub</span></Link>
        <Link to="/profile" className="wallet-bottom-item"><Wallet size={18}/><span>Profile</span></Link>
      </nav>

      {sheet && <div className="wallet-overlay" onClick={() => setSheet(false)}><section className="wallet-sheet" onClick={e => e.stopPropagation()}><div className="wallet-sheet-handle"/><div className="wallet-modal-head"><b>Quick wallet actions</b><button onClick={() => setSheet(false)} aria-label="Close"><X size={18}/></button></div><button className="wallet-sheet-action" onClick={() => { setSheet(false); openModal("topup"); }}><CreditCard size={18}/> Demo Paystack top-up</button><button className="wallet-sheet-action" onClick={() => { setSheet(false); addDemo({ kind: "earning", amount: 2500, label: "Demo creator earning", status: "completed", reference: `EARN-DEMO-${Date.now()}` }); notify("KES 2,500 demo earning added locally. No real funds were credited."); }}><Zap size={18}/> Add demo +KES 2,500 earning</button><button className="wallet-sheet-action" onClick={() => { setSheet(false); openModal("withdraw"); }}><Smartphone size={18}/> Demo M-Pesa withdrawal</button></section></div>}

      {modal && <div className="wallet-overlay" onClick={() => setModal(null)}><section className="wallet-modal" onClick={e => e.stopPropagation()}><div className="wallet-modal-head"><b>{modal === "send" ? "Review P2P transfer" : modal === "withdraw" ? "M-Pesa withdrawal · Demo" : "Paystack top-up · Demo"}</b><button onClick={() => setModal(null)} aria-label="Close"><X size={18}/></button></div><div className="wallet-modal-body">
        {modal === "send" && <><label>Recipient name or @handle<input value={recipient} onChange={e => setRecipient(e.target.value)} placeholder="@username"/></label><label>Amount (KES)<input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.]/g, ""))} placeholder="0.00"/></label><label>Note (optional)<input value={note} onChange={e => setNote(e.target.value)} placeholder="What is this for?"/></label><p className="wallet-disclaimer">This creates a review draft only. No money will be sent.</p><button className="wallet-gradient-button" onClick={submitSendReview}>Review transfer <ChevronDown size={15}/></button></>}
        {modal === "withdraw" && <><p className="wallet-disclaimer">This is a local demo request. It does not call M-Pesa or create a real payout. Real payout setup is in Programs.</p><label>Amount (KES)<input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.]/g, ""))} placeholder="Minimum 1,000"/></label><p className="wallet-modal-hint">Displayed available balance: {money(totalBalance)} · real payout destination {destination?.is_verified ? "verified" : "not verified"}.</p><button className="wallet-gradient-button" onClick={submitDemoWithdraw}>Create demo withdrawal request</button></>}
        {modal === "topup" && <><p className="wallet-disclaimer">Simulated Paystack only. This does not open checkout or charge a card. Use the real Paystack form in Pay &amp; Send for actual payments.</p><label>Amount (KES)<input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.]/g, ""))} placeholder="Minimum 10"/></label><label>Demo reference (optional)<input value={reference} onChange={e => setReference(e.target.value)} placeholder="Auto-generated if blank"/></label><button className="wallet-gradient-button" onClick={submitDemoTopup}>Create demo top-up</button></>}
      </div></section></div>}
      {toast && <div role="status" className="wallet-toast">{toast}</div>}
    </div>
    <style>{walletCss}</style>
  </div>;
}

const walletCss = `
.wallet-stage{width:100%;min-height:100dvh;background:#070812;color:#f8fafc;background-image:radial-gradient(circle at 12% 10%,rgba(168,85,247,.18),transparent 42%),radial-gradient(circle at 88% 18%,rgba(16,185,129,.14),transparent 38%),radial-gradient(circle at 50% 95%,rgba(34,211,238,.12),transparent 45%);display:flex;justify-content:center;overflow:hidden;font-family:inherit}
.wallet-shell{width:100%;height:100dvh;max-width:560px;display:flex;flex-direction:column;overflow:hidden;position:relative;background:#0c0d16;border-left:1px solid rgba(255,255,255,.05);border-right:1px solid rgba(255,255,255,.05)}
@media(min-width:600px){.wallet-shell{height:min(96dvh,960px);margin:auto;border:1px solid rgba(255,255,255,.1);border-radius:28px;box-shadow:0 30px 90px #000b}}
.wallet-topbar{height:54px;flex-shrink:0;padding:0 12px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #ffffff12;background:#0c0d16ed;z-index:5}
.wallet-back{display:flex;align-items:center;gap:6px;color:#f8fafc;font-size:12px;font-weight:650;text-decoration:none;padding:6px;border-radius:9px}
.wallet-top-actions{display:flex;align-items:center;gap:7px}.wallet-online{display:flex;align-items:center;gap:5px;color:#34d399;font-size:10px;border:1px solid #10b98155;background:#10b98118;padding:5px 8px;border-radius:30px}.wallet-online i{width:6px;height:6px;border-radius:50%;background:#34d399}.wallet-live{background:#e11d48;color:white;font-size:9px;font-weight:900;padding:5px 8px;border-radius:30px;letter-spacing:.4px}.wallet-icon{width:30px;height:30px;display:grid;place-items:center;color:white}
.wallet-hero{flex-shrink:0;padding:10px 12px 7px;display:flex;flex-direction:column;gap:8px}.wallet-title-line{display:flex;justify-content:space-between;align-items:center;gap:8px}.wallet-eyebrow{font-size:9px;color:#a78bfa;letter-spacing:1.2px;font-weight:800}.wallet-title-line h1{font-size:19px;line-height:1.3;font-weight:850;letter-spacing:-.4px}.wallet-trust{display:flex;align-items:center;gap:4px;color:#cbd5e1;border:1px solid #ffffff25;background:#ffffff09;padding:5px 8px;border-radius:30px;font-size:10px;white-space:nowrap}
.wallet-payout-card{padding:13px 14px;border-radius:20px;background:radial-gradient(circle at 92% 18%,rgba(16,185,129,.34),transparent 58%),linear-gradient(145deg,#112420,#0f1621 55%,#111322);border:1px solid #10b98148;box-shadow:0 10px 30px #0006;display:flex;flex-direction:column;gap:8px}.wallet-payout-top{display:flex;justify-content:space-between;align-items:center;color:#e2e8f0;font-size:11px;font-weight:700}.wallet-payout-top span:first-child{display:flex;align-items:center;gap:6px}.wallet-currency-tag{background:#ffffff12;border:1px solid #ffffff20;border-radius:20px;padding:3px 8px}.wallet-balance{font-size:28px;font-weight:850;letter-spacing:-.6px;line-height:1.15;text-shadow:0 0 22px #10b98155}.wallet-balance-caption{font-size:10px;color:#a7f3d0}.wallet-mpesa-button{width:100%;display:flex;align-items:center;justify-content:center;gap:7px;padding:10px;border-radius:30px;background:linear-gradient(90deg,#a855f7,#d946ef);color:white;font-size:12px;font-weight:800;box-shadow:0 6px 20px #a855f766}.wallet-payout-foot{border-top:1px solid #ffffff1c;padding-top:8px;display:flex;justify-content:space-between;gap:8px;color:#94a3b8;font-size:10px}.wallet-payout-foot button{color:#fbbf24;font-size:10px;font-weight:700}.wallet-hero-meta{display:flex;justify-content:space-between;gap:8px;color:#94a3b8;font-size:10px}.wallet-hero-meta b{color:#e2e8f0}.wallet-verified{color:#34d399}.wallet-unverified{color:#fbbf24}
.wallet-tabs{flex-shrink:0;margin:0 12px 7px;padding:4px;border-radius:15px;background:#111322;border:1px solid #ffffff12;display:flex;gap:3px;overflow-x:auto;scrollbar-width:none}.wallet-tabs::-webkit-scrollbar{display:none}.wallet-tabs button{flex:1;min-width:max-content;padding:8px 9px;border-radius:11px;color:#94a3b8;font-size:10px;font-weight:700;white-space:nowrap}.wallet-tabs button.active{background:linear-gradient(135deg,#a855f7,#c026d3);color:white;box-shadow:0 4px 14px #a855f766}
.wallet-viewport{flex:1;min-height:0;padding:0 12px 8px;display:flex;flex-direction:column;overflow:hidden}.wallet-panel{flex:1;min-height:0;display:flex;flex-direction:column;gap:9px;overflow:hidden}.wallet-scroll{overflow-y:auto;overscroll-behavior:contain;padding-bottom:6px;scrollbar-width:thin;scrollbar-color:#a855f755 transparent}.wallet-scroll::-webkit-scrollbar{width:4px}.wallet-scroll::-webkit-scrollbar-thumb{background:#a855f755;border-radius:20px}.wallet-section-head{flex-shrink:0;display:flex;justify-content:space-between;gap:8px;padding:0 2px;color:#94a3b8;font-size:10px;font-weight:800;letter-spacing:.65px}.wallet-section-head span:last-child{font-weight:500;letter-spacing:0;text-transform:none}
.wallet-feature{flex-shrink:0;padding:12px;border-radius:17px;background:#111322;border:1px solid #ffffff12;display:flex;flex-direction:column;gap:9px}.wallet-feature.emerald{border-color:#10b98144;background:linear-gradient(135deg,#10b98113,#111322)}.wallet-feature-row{display:flex;align-items:center;gap:9px;min-width:0}.wallet-feature-icon{width:36px;height:36px;flex-shrink:0;display:grid;place-items:center;border-radius:11px}.wallet-feature-icon.violet{background:#a855f728;color:#c084fc}.wallet-feature-icon.cyan{background:#22d3ee20;color:#67e8f9}.wallet-feature-icon.emerald{background:#10b98120;color:#34d399}.wallet-feature-icon.amber{background:#f59e0b20;color:#fbbf24}.wallet-feature-copy{flex:1;min-width:0}.wallet-feature-copy b{font-size:13px}.wallet-feature-copy p{font-size:10px;line-height:1.4;color:#94a3b8;margin-top:2px}.wallet-status,.wallet-pill{font-size:9px;font-weight:800;color:#34d399;background:#10b98120;border:1px solid #10b98144;padding:4px 7px;border-radius:30px;white-space:nowrap}.wallet-pill{color:#cbd5e1;background:#ffffff0c;border-color:#ffffff20}
.wallet-kpis{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}.wallet-kpis>div{min-width:0;text-align:center;padding:9px 5px;border-radius:12px;background:#111322;border:1px solid #ffffff10}.wallet-feature .wallet-kpis>div{background:#080b14aa}.wallet-kpis small{display:block;font-size:9px;color:#94a3b8;margin-bottom:3px}.wallet-kpis b{font-size:12px;font-weight:850;overflow-wrap:anywhere}
.wallet-inline-actions{display:flex;gap:7px}.wallet-inline-actions button,.wallet-text-button,.wallet-link-button{font-size:10px;color:#c4b5fd;font-weight:750;border:1px solid #ffffff20;border-radius:9px;padding:7px 10px}.wallet-text-button{margin-left:auto;white-space:nowrap}.wallet-ledger-row{display:flex;align-items:center;gap:9px;padding:9px 1px;border-top:1px solid #ffffff10;min-width:0}.wallet-ledger-icon{width:32px;height:32px;border-radius:10px;display:grid;place-items:center;flex-shrink:0;background:#22d3ee15;color:#67e8f9}.wallet-ledger-copy{min-width:0;flex:1}.wallet-ledger-copy b{display:block;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.wallet-ledger-copy small{display:block;color:#94a3b8;font-size:9px;margin-top:2px}.wallet-ledger-status{text-transform:uppercase;letter-spacing:.4px}.wallet-ledger-row>strong,.wallet-ledger-right>strong{font-size:11px;white-space:nowrap}.wallet-ledger-right{text-align:right;flex-shrink:0}.positive{color:#34d399}.negative{color:#fb7185}.wallet-disclaimer{font-size:9px;line-height:1.45;color:#94a3b8;padding:8px 9px;border:1px solid #ffffff12;border-radius:10px;background:#ffffff06}
.wallet-activity-controls{display:flex;justify-content:space-between;align-items:center;gap:7px;flex-shrink:0}.wallet-chip-row{display:flex;gap:5px;overflow-x:auto}.wallet-chip-row button{padding:5px 9px;border-radius:30px;background:#111322;border:1px solid #ffffff12;color:#94a3b8;font-size:10px;white-space:nowrap}.wallet-chip-row button.active{color:white;border-color:#22d3ee;background:#22d3ee20}.wallet-currency-select{padding:5px 8px;border-radius:9px;background:#111322;border:1px solid #ffffff25;color:white;font-size:10px}.wallet-ledger-box{flex:1;min-height:0;overflow-y:auto;border-radius:16px;background:#111322;border:1px solid #ffffff12;padding:0 10px}.wallet-empty{padding:25px 10px;text-align:center;color:#94a3b8;font-size:11px}.wallet-row-actions{display:flex;justify-content:flex-end;gap:4px;margin-top:4px}.wallet-row-actions button{font-size:9px;padding:3px 6px;border-radius:6px;background:#ffffff12;color:#c4b5fd}
.wallet-chart-card{flex-shrink:0;padding:13px;border-radius:17px;background:#111322;border:1px solid #ffffff12;display:flex;flex-direction:column;gap:12px}.wallet-chart-card>div:first-child b{font-size:13px}.wallet-chart-card>div:first-child p{font-size:10px;color:#94a3b8;margin-top:3px}.wallet-chart-bars{height:145px;display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:8px;align-items:end;padding:5px 2px 0}.wallet-bar-col{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:6px}.wallet-bar-track{height:100%;width:100%;display:flex;align-items:flex-end;padding:2px;border-radius:30px;overflow:hidden;background:#ffffff0c;border:1px solid #ffffff0a}.wallet-bar-fill{width:100%;min-height:4px;border-radius:30px;background:linear-gradient(180deg,#22d3ee,#10b981);box-shadow:0 0 12px #10b98177;transition:height .3s}.wallet-bar-col span{font-size:9px;color:#94a3b8}
.wallet-gradient-button{width:100%;display:flex;align-items:center;justify-content:center;gap:7px;padding:10px;border-radius:11px;background:linear-gradient(90deg,#a855f7,#22d3ee);color:white;font-size:11px;font-weight:800}.wallet-link-button{display:inline-flex;align-self:flex-start;text-decoration:none}.wallet-bottom-nav{height:60px;flex-shrink:0;display:grid;grid-template-columns:repeat(7,minmax(0,1fr));align-items:center;background:#0c0d16f5;border-top:1px solid #ffffff12;z-index:5}.wallet-bottom-item{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;color:#94a3b8;text-decoration:none;font-size:9px;font-weight:650}.wallet-fab{width:43px;height:43px;margin:-17px auto 0;border-radius:50%;display:grid;place-items:center;color:white;background:linear-gradient(135deg,#c084fc,#a855f7,#22d3ee);box-shadow:0 0 22px #a855f7a6}.wallet-overlay{position:absolute;inset:0;z-index:30;background:#05060ccc;backdrop-filter:blur(6px);display:flex;align-items:flex-end;justify-content:center}.wallet-sheet,.wallet-modal{width:100%;max-height:82%;overflow:hidden;background:#121424;border:1px solid #ffffff25;border-bottom:0;border-radius:23px 23px 0 0;box-shadow:0 -15px 50px #0009}.wallet-sheet{padding:12px 16px 26px}.wallet-sheet-handle{width:40px;height:4px;background:#ffffff40;border-radius:9px;margin:0 auto 13px}.wallet-modal-head{display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-bottom:1px solid #ffffff12;font-size:13px}.wallet-modal-head button{color:#cbd5e1}.wallet-sheet-action{width:100%;display:flex;align-items:center;gap:12px;padding:13px 4px;border-bottom:1px solid #ffffff12;color:#e2e8f0;text-align:left;font-size:12px}.wallet-modal-body{padding:14px 16px 22px;display:flex;flex-direction:column;gap:11px;overflow-y:auto;max-height:65vh}.wallet-modal-body label{display:flex;flex-direction:column;gap:6px;color:#cbd5e1;font-size:11px;font-weight:650}.wallet-modal-body input{width:100%;padding:10px 12px;border-radius:10px;background:#080b14;border:1px solid #ffffff25;color:white;font-size:12px;outline:none}.wallet-modal-hint{font-size:10px;color:#94a3b8}.wallet-toast{position:absolute;z-index:50;top:65px;left:50%;transform:translateX(-50%);max-width:90%;padding:9px 14px;border-radius:30px;background:#171a2d;border:1px solid #22d3ee;color:white;font-size:10px;box-shadow:0 10px 30px #000a;white-space:normal;text-align:center}
`;
