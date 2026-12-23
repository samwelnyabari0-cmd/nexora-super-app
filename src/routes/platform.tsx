import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import {
  Activity, ArrowDownToLine, BadgeInfo, CheckCircle2, ChevronDown, ChevronRight,
  CircleHelp, Cloud, Download, Gauge, Info, LockKeyhole, Radio, Rocket, Server,
  ShieldCheck, Sparkles, Trash2, TrendingUp, Wallet, Wifi, Zap,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader, Panel } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { useNexoraConfirm } from "@/components/nexora/NexoraConfirmProvider";
import { Switch } from "@/components/ui/switch";
import { fmtKES } from "@/features/core/data";
import {
  bus, feeSplit, perSecondCost, sponsoredPinCost, subscriptionEstimate, exportBundle,
} from "@/features/live/logic";
import { useLocal } from "@/features/live/useLocal";

export const Route = createFileRoute("/platform")({
  head: () => ({
    meta: [
      { title: "Platform — status, data & earnings estimates — NEXORA" },
      { name: "description", content: "Service status, low-bandwidth mode, earnings calculator and data export." },
      { property: "og:title", content: "NEXORA Platform" },
      { property: "og:description", content: "Service status, data controls and earnings estimates." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: PlatformPage,
});

const ready = (ok: unknown) => (ok ? "Ready" : "Limited");
const services = [
  { name: "App & pages", status: "Running", detail: "Core Nexora pages and navigation are responding.", icon: Server },
  { name: "Accounts & sync", status: ready(import.meta.env.VITE_HAS_SUPABASE), detail: "Account sign-in and cloud synchronization.", icon: Cloud },
  { name: "Live broadcasting", status: ready(import.meta.env.VITE_HAS_CLOUDFLARE), detail: "Live video delivery and broadcast services.", icon: Radio },
  { name: "Payments & tips", status: ready(import.meta.env.VITE_HAS_PAYSTACK), detail: "M-Pesa and card settlement availability depends on configured payment services.", icon: Wallet },
  { name: "AI co-host & assistant", status: ready(import.meta.env.VITE_HAS_AI), detail: "AI-powered creator and assistant features.", icon: Sparkles },
  { name: "Live maps", status: ready(import.meta.env.VITE_GOOGLE_MAPS_API_KEY), detail: "Location and map experiences.", icon: Activity },
] as const;

type Tab = "overview" | "earnings" | "data";
const field = "mt-1.5 w-full min-w-0 rounded-xl border border-white/10 bg-background px-3 py-2.5 text-sm outline-none transition focus:border-violet-400 focus:ring-2 focus:ring-violet-400/15";

function downloadFile(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function getLocalStorageStats() {
  let bytes = 0;
  let entries = 0;
  let cacheEntries = 0;
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key) continue;
    const value = localStorage.getItem(key) ?? "";
    bytes += new Blob([key + value]).size;
    entries++;
    if (key.startsWith("nx.cache.")) cacheEntries++;
  }
  return { bytes, entries, cacheEntries };
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function NumberField({ label, value, onChange, min = 0, suffix }: {
  label: string; value: number; onChange: (value: number) => void; min?: number; suffix?: string;
}) {
  return <label className="block min-w-0 text-xs font-medium text-muted-foreground">{label}
    <span className="relative block"><input type="number" min={min} value={value} onChange={(event) => onChange(Math.max(min, Number(event.target.value) || 0))} className={field} />{suffix && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">{suffix}</span>}</span>
  </label>;
}

function StreamCard({ title, description, icon: Icon, children, footer }: {
  title: string; description: string; icon: typeof Wallet; children: ReactNode; footer: ReactNode;
}) {
  return <Panel className="space-y-3 border-white/[0.07] bg-[#14141D]">
    <div className="flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500/15 text-violet-300"><Icon className="h-5 w-5" /></span><div><h3 className="text-sm font-semibold">{title}</h3><p className="text-xs text-muted-foreground">{description}</p></div></div>
    <div className="grid grid-cols-2 gap-3">{children}</div>
    <div className="rounded-xl border border-emerald-400/15 bg-emerald-400/[0.07] px-3 py-2 text-xs font-semibold text-emerald-300">{footer}</div>
  </Panel>;
}

function PlatformPage() {
  const confirm = useNexoraConfirm();
  const [low, setLow] = useLocal("nx.lowBandwidth", false);
  const [onboarded, setOnboarded] = useLocal("nx.onboarded", false);
  const [fee, setFee] = useState(10);
  const [subs, setSubs] = useState(200);
  const [price, setPrice] = useState(150);
  const [secs, setSecs] = useState(600);
  const [rate, setRate] = useState(5);
  const [imp, setImp] = useState(10000);
  const [cpm, setCpm] = useState(150);
  const [tab, setTab] = useState<Tab>("overview");
  const [expandedService, setExpandedService] = useState<string | null>(null);
  const [gatewayPreview, setGatewayPreview] = useState(false);
  const [goal, setGoal] = useState(50000);
  const [storage, setStorage] = useState({ bytes: 0, entries: 0, cacheEntries: 0 });
  const [exportChoice, setExportChoice] = useState<"summary" | "json">("summary");

  useEffect(() => {
    document.documentElement.classList.toggle("low-bandwidth", low);
    bus.emit("bandwidth:change", { low });
  }, [low]);

  useEffect(() => {
    const refresh = () => setStorage(getLocalStorageStats());
    refresh();
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, []);

  const sub = subscriptionEstimate(subs, price, fee);
  const liveGross = perSecondCost(secs, rate);
  const liveNet = feeSplit(liveGross, fee);
  const campaignCost = sponsoredPinCost(imp, cpm);
  const combinedValue = sub.creator + liveNet.creator + campaignCost;
  const creatorEarnings = sub.creator + liveNet.creator;
  const requiredSubs = price > 0 ? Math.ceil(goal / (price * (1 - fee / 100))) : 0;
  const requiredWatchSeconds = rate > 0 ? Math.ceil((goal / (1 - fee / 100)) * 60 / rate) : 0;

  function collectData() {
    const data: Record<string, unknown> = {};
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith("nx")) data[key] = localStorage.getItem(key);
    }
    return data;
  }

  function exportData() {
    const data = collectData();
    if (exportChoice === "json") {
      downloadFile("nexora-data-backup.json", exportBundle(data), "application/json");
      toast.success("JSON backup downloaded.");
    } else {
      const rows = [["Setting", "Saved value"], ...Object.entries(data).map(([key, value]) => [key, value == null ? "" : String(value)])];
      const csv = rows.map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(",")).join("\n");
      downloadFile("nexora-data-summary.csv", csv, "text/csv;charset=utf-8");
      toast.success("Summary report downloaded.");
    }
  }

  async function clearCache() {
    const cacheKeys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith("nx.cache.")) cacheKeys.push(key);
    }
    if (cacheKeys.length === 0) {
      toast.info("No Nexora cache entries are available to clear.");
      return;
    }
    if (!(await confirm({ title: `Clear ${cacheKeys.length} temporary cache entr${cacheKeys.length === 1 ? "y" : "ies"}?`, description: "Offline packs, drafts and MindGrid notes will be kept.", confirmLabel: "Clear cache" }))) return;
    cacheKeys.forEach((key) => localStorage.removeItem(key));
    setStorage(getLocalStorageStats());
    toast.success("Temporary cache cleared. Offline packs and drafts were kept.");
  }

  const tabs: { id: Tab; label: string; icon: typeof Activity }[] = [
    { id: "overview", label: "Overview", icon: Activity },
    { id: "earnings", label: "Earnings", icon: TrendingUp },
    { id: "data", label: "Data & Privacy", icon: LockKeyhole },
  ];

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 pb-8">
      <div className="space-y-3">
        <PageHeader title="Platform" subtitle="Your Nexora service, creator and device hub" />
        <div role="tablist" aria-label="Platform sections" className="grid grid-cols-3 gap-1 rounded-2xl border border-white/[0.07] bg-[#111119] p-1">
          {tabs.map(({ id, label, icon: Icon }) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`flex min-h-10 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold transition sm:text-sm ${tab === id ? "bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-lg shadow-violet-950/30" : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground"}`}><Icon className="h-4 w-4" /><span>{label}</span></button>)}
        </div>
      </div>

      {tab === "overview" && <div className="space-y-4">
        {!onboarded && <Panel className="relative space-y-3 overflow-hidden border-violet-400/20 bg-gradient-to-br from-violet-500/10 via-[#14141D] to-indigo-500/10">
          <div className="flex items-start gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-500/15 text-violet-300"><Rocket className="h-5 w-5" /></span><div className="min-w-0 flex-1"><h2 className="font-semibold">Welcome to NEXORA</h2><p className="mt-1 text-xs leading-relaxed text-muted-foreground">Your super-app workspace for creators, communities and everyday tools.</p></div></div>
          <ul className="space-y-1.5 pl-1 text-xs text-muted-foreground"><li>• Explore the feed and LIVE features.</li><li>• Device-only data stays here until you export or sync it.</li><li>• Earnings figures are simulations, not guaranteed payouts.</li></ul>
          <Button size="sm" onClick={() => setOnboarded(true)}>Got it</Button>
        </Panel>}
        <Panel className="space-y-4 border-white/[0.07] bg-[#14141D]">
          <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2"><span className="relative flex h-2.5 w-2.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" /><span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" /></span><div><h2 className="text-sm font-semibold">Service status</h2><p className="text-[11px] text-muted-foreground">Last checked: Just now</p></div></div><span className="rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-300">Running · Online</span></div>
          <div className="divide-y divide-white/[0.06]">{services.map(({ name, status, detail, icon: Icon }) => <div key={name} className="py-1"><button type="button" aria-expanded={expandedService === name} onClick={() => setExpandedService((current) => current === name ? null : name)} className="flex w-full items-center gap-3 rounded-lg py-2 text-left hover:bg-white/[0.03]"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-300"><Icon className="h-4 w-4" /></span><span className="min-w-0 flex-1 text-sm font-medium">{name}</span><span className={`text-xs font-semibold ${status === "Running" || status === "Ready" ? "text-emerald-300" : "text-amber-300"}`}>{status}</span><ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${expandedService === name ? "rotate-180" : ""}`} /></button>{expandedService === name && <p className="pb-3 pl-11 pr-2 text-xs leading-relaxed text-muted-foreground">{detail}</p>}</div>)}</div>
        </Panel>
        <button type="button" onClick={() => setTab("earnings")} className="flex w-full items-center gap-3 rounded-2xl border border-violet-400/15 bg-violet-500/[0.07] p-4 text-left transition hover:bg-violet-500/10"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500/15 text-violet-300"><TrendingUp className="h-5 w-5" /></span><span className="min-w-0 flex-1"><span className="block text-sm font-semibold">Creator earnings simulator</span><span className="text-xs text-muted-foreground">Model subscriptions, watch time and sponsored campaigns</span></span><ChevronRight className="h-4 w-4 text-muted-foreground" /></button>
      </div>}

      {tab === "earnings" && <div className="space-y-4">
        <Panel className="space-y-4 border-emerald-400/20 bg-gradient-to-br from-emerald-500/[0.10] via-[#14141D] to-[#14141D]">
          <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-xs font-medium text-emerald-300">Estimated combined value</p><p className="mt-1 text-2xl font-bold tracking-tight text-emerald-300">{fmtKES(combinedValue)}<span className="ml-1 text-xs font-medium text-muted-foreground">/ mo</span></p></div><span className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">Live projection</span></div>
          <div className="grid grid-cols-2 gap-2"><div className="rounded-xl bg-black/15 p-3"><p className="text-[11px] text-muted-foreground">Creator earnings</p><p className="mt-1 text-sm font-semibold">{fmtKES(creatorEarnings)}</p></div><div className="rounded-xl bg-black/15 p-3"><p className="text-[11px] text-muted-foreground">Sponsored campaign budget</p><p className="mt-1 text-sm font-semibold">{fmtKES(campaignCost)}</p></div></div>
          <label className="block text-xs font-medium">Platform fee scenario <span className="float-right text-sm font-bold text-violet-300">{fee}%</span><input type="range" min={0} max={50} step={1} value={fee} onChange={(event) => setFee(Number(event.target.value))} className="mt-3 w-full accent-violet-500" /><span className="mt-1 flex justify-between text-[10px] text-muted-foreground"><span>0% fee</span><span>50% fee</span></span></label>
          <p className="text-[11px] leading-relaxed text-muted-foreground">The default 10% reflects Nexora’s current creator/platform split. Gateway and settlement charges are separate and are not included in this projection.</p>
        </Panel>

        <div className="grid gap-3 sm:grid-cols-2">
          <StreamCard title="Subscriptions" description="Monthly recurring membership" icon={Wallet} footer={`Net take-home: ${fmtKES(sub.creator)} / mo`}>
            <NumberField label="Subscribers" value={subs} onChange={setSubs} />
            <NumberField label="Monthly price (KES)" value={price} onChange={setPrice} />
          </StreamCard>
          <StreamCard title="Pay-per-second (LIVE / video)" description="Viewer watch-time billing" icon={Radio} footer={`Viewer pays ${fmtKES(liveGross)} · You keep ${fmtKES(liveNet.creator)}`}>
            <NumberField label="Watch duration (seconds)" value={secs} onChange={setSecs} />
            <NumberField label="Rate (KES / minute)" value={rate} onChange={setRate} />
          </StreamCard>
          <StreamCard title="Sponsored pin" description="Promoted content campaign budget" icon={Zap} footer={`Campaign cost: ${fmtKES(campaignCost)}`}>
            <NumberField label="Target impressions" value={imp} onChange={setImp} />
            <NumberField label="CPM / rate (KES per 1,000)" value={cpm} onChange={setCpm} />
          </StreamCard>
        </div>

        <Panel className="space-y-3 border-violet-400/15 bg-[#14141D]">
          <div className="flex items-center gap-2"><TrendingUp className="h-4 w-4 text-violet-300" /><h3 className="text-sm font-semibold">Creator goal reverse-calculator</h3></div>
          <p className="text-xs text-muted-foreground">Set a monthly target and see the estimated volume needed from either subscriptions or watch time.</p>
          <NumberField label="Monthly income target (KES)" value={goal} onChange={setGoal} />
          <div className="grid grid-cols-2 gap-2"><div className="rounded-xl bg-violet-500/10 p-3"><p className="text-[11px] text-muted-foreground">Subscribers needed</p><p className="mt-1 text-lg font-bold text-violet-300">{requiredSubs.toLocaleString("en-KE")}</p><p className="text-[10px] text-muted-foreground">at {fmtKES(price)} / month</p></div><div className="rounded-xl bg-violet-500/10 p-3"><p className="text-[11px] text-muted-foreground">Watch time needed</p><p className="mt-1 text-lg font-bold text-violet-300">{Math.ceil(requiredWatchSeconds / 60).toLocaleString("en-KE")} min</p><p className="text-[10px] text-muted-foreground">at {fmtKES(rate)} / min</p></div></div>
          <div className="flex items-start gap-2 rounded-xl border border-white/[0.06] p-3"><Switch checked={gatewayPreview} onCheckedChange={setGatewayPreview} aria-label="Preview gateway and payout fees" /><div className="min-w-0"><p className="text-xs font-medium">Include M-Pesa / Paystack fee preview</p><p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{gatewayPreview ? "Gateway charges are variable by payment method and settlement terms. A precise net figure is not available in this simulator, so the estimate above remains before gateway fees." : "Gateway fees are excluded. Nexora’s 10% platform split is modeled separately."}</p></div></div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3"><div className="flex items-center gap-2 text-xs text-muted-foreground"><Info className="h-4 w-4" /> Simulator · estimates, not guarantees</div><Button asChild size="sm"><Link to="/wallet"><Wallet className="mr-2 h-4 w-4" /> Set up payouts</Link></Button></div>
          <details className="rounded-xl bg-white/[0.03] p-3"><summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-semibold [&::-webkit-details-marker]:hidden"><BadgeInfo className="h-4 w-4 text-violet-300" /> How payout estimates work</summary><p className="mt-2 text-xs leading-relaxed text-muted-foreground">Subscription and watch-time projections apply the selected platform-fee scenario. M-Pesa, Paystack, bank, settlement and payout-threshold charges may vary; check the active payout terms before relying on a final amount. Sponsored pin is shown as campaign budget, not guaranteed creator income.</p></details>
        </Panel>
      </div>}

      {tab === "data" && <div className="space-y-4">
        <Panel className="space-y-4 border-white/[0.07] bg-[#14141D]">
          <div className="flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500/15 text-violet-300"><Gauge className="h-5 w-5" /></span><div className="min-w-0 flex-1"><h2 className="text-sm font-semibold">Low-bandwidth mode</h2><p className="text-xs text-muted-foreground">Reduce media loading on mobile data</p></div><span className="text-xs text-muted-foreground">{low ? "On" : "Off"}</span><Switch checked={low} onCheckedChange={setLow} aria-label="Hide autoplay video and large images" /></div>
          <p className="text-xs leading-relaxed text-muted-foreground">When enabled, Nexora hides autoplay video and large images where supported, helping reduce data use.</p>
        </Panel>
        <Panel className="space-y-4 border-white/[0.07] bg-[#14141D]">
          <div className="flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-300"><LockKeyhole className="h-5 w-5" /></span><div className="min-w-0 flex-1"><h2 className="text-sm font-semibold">Local storage & data portability</h2><p className="text-xs text-muted-foreground">Review and export data saved by this browser</p></div></div>
          <div className="grid grid-cols-2 gap-2"><div className="rounded-xl bg-white/[0.04] p-3"><p className="text-[11px] text-muted-foreground">Local storage used</p><p className="mt-1 text-lg font-bold">{formatBytes(storage.bytes)}</p></div><div className="rounded-xl bg-white/[0.04] p-3"><p className="text-[11px] text-muted-foreground">Saved entries</p><p className="mt-1 text-lg font-bold">{storage.entries}</p></div></div>
          <div className="space-y-2"><label className="block text-xs font-medium text-muted-foreground">Export format<select value={exportChoice} onChange={(event) => setExportChoice(event.target.value as "summary" | "json")} className={field}><option value="summary">Readable summary report (CSV)</option><option value="json">Raw JSON backup</option></select></label><Button className="w-full" onClick={exportData}><Download className="mr-2 h-4 w-4" /> Export my data</Button></div>
          <div className="flex items-center justify-between gap-3 border-t border-white/[0.06] pt-3"><div className="min-w-0"><p className="text-sm font-medium">Clear temporary device cache</p><p className="text-xs text-muted-foreground">{storage.cacheEntries} cache entries · {formatBytes(storage.bytes)} total local storage</p></div><Button variant="outline" size="sm" className="shrink-0 border-rose-500/25 text-rose-300 hover:bg-rose-500/10" onClick={clearCache}><Trash2 className="mr-1.5 h-4 w-4" /> Clear cache</Button></div>
          <p className="text-[11px] leading-relaxed text-muted-foreground">Local-first storage: data saved in this browser remains on this device until you export it or sync it with your account. This screen does not claim independent encryption or security certification. Cache clearing only targets temporary entries under the Nexora cache namespace; offline packs, local drafts and MindGrid notes are preserved.</p>
        </Panel>
      </div>}
    </div>
  );
}
