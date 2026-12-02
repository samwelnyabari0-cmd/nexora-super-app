import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft, CircleHelp, ShieldAlert, ShieldCheck, Wallet, Compass,
  MessageSquareText, Smartphone, Users, RefreshCw, Clock3,
} from "lucide-react";
import { useSession } from "@/lib/session";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/account-status")({
  head: () => ({
    meta: [
      { title: "Account status — NEXORA" },
      { name: "description", content: "Review your Nexora account standing and verified feature-access decisions." },
    ],
  }),
  component: AccountStatus,
});

type HealthStatus = "eligible" | "restricted" | "under_review" | "not_verified";
type HealthCheck = {
  area: string;
  title: string;
  description: string;
  status: HealthStatus;
  reason: string | null;
  reviewed_at: string | null;
};
type HealthResponse = {
  overall_status: HealthStatus;
  checks: HealthCheck[];
  verified_at: string | null;
};

const icons: Record<string, typeof MessageSquareText> = {
  content_messages: MessageSquareText,
  recommendations_discovery: Compass,
  monetization_wallet: Wallet,
  mini_apps_wallet_services: Smartphone,
  age_safety: Users,
};
const statusCopy: Record<HealthStatus, string> = {
  eligible: "Eligible",
  restricted: "Restricted",
  under_review: "Under review",
  not_verified: "Not verified",
};
const statusStyle: Record<HealthStatus, string> = {
  eligible: "border-emerald-400/25 bg-emerald-400/10 text-emerald-200",
  restricted: "border-rose-400/25 bg-rose-400/10 text-rose-200",
  under_review: "border-amber-400/25 bg-amber-400/10 text-amber-200",
  not_verified: "border-white/10 bg-white/[0.04] text-white/55",
};

function AccountStatus() {
  const { user } = useSession();
  const metadata = (user?.user_metadata ?? {}) as Record<string, unknown>;
  const displayName = String(metadata.display_name ?? metadata.full_name ?? user?.email?.split("@")[0] ?? "Nexora creator");
  const avatar = typeof metadata.avatar_url === "string" ? metadata.avatar_url : null;
  const initials = useMemo(() => displayName.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "N", [displayName]);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function loadHealth() {
    setLoading(true);
    setError("");
    try {
      const { data, error: rpcError } = await (supabase as any).rpc("get_my_account_health");
      if (rpcError) throw rpcError;
      if (!data || !Array.isArray(data.checks) || data.checks.length !== 5) {
        throw new Error("Nexora returned an incomplete account-health record.");
      }
      setHealth(data as HealthResponse);
    } catch {
      setHealth(null);
      setError("Verified account-health information is temporarily unavailable. No eligibility or restriction decision can be confirmed.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void loadHealth(); }, [user?.id]);

  const overall = health?.overall_status ?? "not_verified";
  const verifiedCount = health?.checks.filter((check) => check.status !== "not_verified").length ?? 0;
  const OverallIcon = overall === "eligible" ? ShieldCheck : ShieldAlert;

  return (
    <main className="mx-auto max-w-2xl space-y-5 pb-10">
      <header className="sticky top-0 z-20 -mx-3 flex items-center gap-3 border-b border-white/[0.07] bg-background/90 px-3 py-3 backdrop-blur-xl sm:-mx-4 sm:px-4">
        <Link to="/settings" aria-label="Back to settings" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] hover:bg-white/[0.08]"><ArrowLeft className="h-4 w-4" /></Link>
        <div className="min-w-0 flex-1"><h1 className="text-base font-semibold">Account status</h1><p className="text-xs text-muted-foreground">Your account standing and feature access</p></div>
        <Link to="/dashboard" className="text-xs font-medium text-violet-300 hover:text-violet-200">Dashboard</Link>
      </header>

      <section className="rounded-2xl border border-white/[0.09] bg-gradient-to-br from-violet-500/[0.10] via-[#171720] to-[#14141B] p-4 sm:p-5">
        <div className="flex items-center gap-3">
          <div className="relative h-16 w-16 shrink-0">
            {avatar ? <img src={avatar} alt="" className="h-16 w-16 rounded-full border border-white/15 object-cover" /> : <div className="flex h-16 w-16 items-center justify-center rounded-full border border-white/10 bg-violet-500/15 text-lg font-bold text-violet-200">{initials}</div>}
            <span className="absolute -bottom-1 -right-1 flex h-7 w-7 items-center justify-center rounded-full border-2 border-[#171720] bg-violet-400 text-[#171020]"><OverallIcon className="h-4 w-4" /></span>
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium uppercase tracking-[0.12em] text-violet-200/80">Account health</p>
            <h2 className="mt-1 text-lg font-semibold leading-tight">{loading ? "Checking account status…" : statusCopy[overall]}</h2>
            <p className="mt-1 truncate text-xs text-white/55">{displayName}</p>
          </div>
          <Button variant="outline" size="icon" aria-label="Refresh account health" disabled={loading} onClick={() => void loadHealth()} className="shrink-0 border-white/10 bg-white/[0.04]"><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /></Button>
        </div>
        <p className="mt-4 text-sm leading-6 text-white/75">
          {error || (overall === "eligible"
            ? "All five account-health areas have verified eligible decisions."
            : overall === "restricted"
              ? "At least one feature area has an active restriction decision. Review the details below."
              : overall === "under_review"
                ? "At least one feature area is currently under review. A final eligibility decision is not yet available."
                : "Nexora has not verified every account-health area yet. A missing record is not evidence of a restriction or approval.")}
        </p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <div className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5"><p className="text-[10px] uppercase tracking-wide text-white/45">Overall status</p><p className="mt-1 text-sm font-semibold">{loading ? "Checking…" : statusCopy[overall]}</p></div>
          <div className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5"><p className="text-[10px] uppercase tracking-wide text-white/45">Verified areas</p><p className="mt-1 text-sm font-semibold">{loading ? "—" : `${verifiedCount} of 5`}</p></div>
        </div>
      </section>

      <section className="space-y-3">
        <div><h2 className="text-sm font-semibold">Account checks</h2><p className="mt-1 text-xs text-muted-foreground">Statuses combine verified automated checks with moderator decisions. Automated risk signals can request review, but do not automatically ban or restrict your account.</p></div>
        <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#14141B]">
          {loading ? <div className="p-5 text-sm text-muted-foreground">Loading verified account checks…</div> : (health?.checks ?? []).map((check, index) => {
            const Icon = icons[check.area] ?? ShieldAlert;
            return <div key={check.area} className={`flex items-start gap-3 p-4 ${index ? "border-t border-white/[0.06]" : ""}`}>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] text-white/65"><Icon className="h-[18px] w-[18px]" /></span>
              <div className="min-w-0 flex-1"><p className="text-sm font-medium">{check.title}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{check.description}</p>
                {check.reason && <p className="mt-2 rounded-lg border border-white/[0.07] bg-white/[0.03] p-2 text-xs leading-5 text-white/65">{check.reason}</p>}
                {check.reviewed_at && <p className="mt-2 flex items-center gap-1 text-[10px] text-white/40"><Clock3 className="h-3 w-3" /> Updated {new Date(check.reviewed_at).toLocaleString()}</p>}
              </div>
              <span className={`shrink-0 rounded-full border px-2 py-1 text-[10px] font-medium ${statusStyle[check.status]}`}>{statusCopy[check.status]}</span>
            </div>;
          })}
          {!loading && error && <div className="p-4 text-xs text-amber-200/80">The five areas could not be loaded. Please refresh later.</div>}
        </div>
      </section>

      <section className="rounded-2xl border border-white/[0.08] bg-[#14141B] p-4">
        <div className="flex items-start gap-3"><CircleHelp className="mt-0.5 h-5 w-5 shrink-0 text-violet-300" /><div><h2 className="text-sm font-semibold">Need help with an account decision?</h2><p className="mt-1 text-xs leading-5 text-muted-foreground">Contact Nexora Support if you have questions about a feature limit, content decision, wallet access or account safety.</p><Button asChild className="mt-3 h-9 rounded-xl"><Link to="/help">Visit Help & Support</Link></Button></div></div>
      </section>

      <p className="text-center text-[11px] leading-5 text-muted-foreground">Low-risk eligibility may be established by verified automated checks. Restrictions require a reviewed decision. Wallet withdrawals and external M-Pesa or bank payouts remain separately gated.</p>
    </main>
  );
}
