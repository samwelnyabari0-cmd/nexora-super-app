import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft, ChevronDown, CircleHelp, ShieldAlert, ShieldCheck, Wallet, Compass,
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
type StandingStatus = "good_standing" | "restricted" | "under_review";
type VerificationStatus = "not_required" | "verified" | "required";
type HealthCheck = {
  area: string;
  title: string;
  description: string;
  status: HealthStatus;
  reason?: string | null;
  standing_status?: StandingStatus;
  feature_access_status?: HealthStatus;
  verification_status?: VerificationStatus;
  payment_verification_status?: "required" | "not_applicable";
  reviewed_at: string | null;
};
type HealthResponse = {
  overall_status: HealthStatus;
  overall_standing: StandingStatus;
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
const standingCopy: Record<StandingStatus, string> = {
  good_standing: "Good standing",
  restricted: "Restricted",
  under_review: "Under review",
};
const verificationCopy: Record<VerificationStatus, string> = {
  not_required: "No extra verification",
  verified: "Verified",
  required: "Verification required",
};
const statusCopy: Record<HealthStatus, string> = {
  eligible: "Eligible",
  restricted: "Restricted",
  under_review: "Under review",
  not_verified: "Not verified",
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
  const [expandedArea, setExpandedArea] = useState<string | null>(null);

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
      setError("Account-health information is temporarily unavailable. Please refresh shortly.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void loadHealth(); }, [user?.id]);

  const overall = health?.overall_standing ?? (
    health?.checks.some((check) => check.status === "restricted") ? "restricted" :
    health?.checks.some((check) => check.status === "under_review") ? "under_review" : "good_standing"
  );
  const getStanding = (check: HealthCheck): StandingStatus => check.standing_status ??
    (check.status === "restricted" || check.status === "under_review" ? check.status : "good_standing");
  const getFeatureAccess = (check: HealthCheck): HealthStatus => check.feature_access_status ?? (
    check.area === "mini_apps_wallet_services" && check.status === "not_verified" ? "eligible" : check.status
  );
  const getUserExplanation = (check: HealthCheck): string => {
    const standing = getStanding(check);
    if (standing === "restricted") return "Some features in this area are limited. Contact Nexora Support if you need help.";
    if (standing === "under_review") return "This area is being checked. A review does not automatically mean a policy violation.";
    switch (check.area) {
      case "content_messages": return "Everyday posting, messaging and interactions are available while your account remains in good standing.";
      case "recommendations_discovery": return "Your posts can be considered for Feed, Search and Explore recommendations based on relevance and quality.";
      case "monetization_wallet": return "Creator and payout checks must be completed before earning or withdrawing money.";
      case "mini_apps_wallet_services": return "Ordinary Mini-Apps are available. Paystack and M-Pesa services require separate payment checks.";
      case "age_safety": return "Age-appropriate protections are active. Age-restricted features require age assurance.";
      default: return "Your account is currently in good standing for this area.";
    }
  };
  const getVerification = (check: HealthCheck): VerificationStatus => check.verification_status ?? (
    ["monetization_wallet", "mini_apps_wallet_services", "age_safety"].includes(check.area)
      ? check.status === "eligible" ? "verified" : "required"
      : "not_required"
  );
  const goodStandingCount = health?.checks.filter((check) => getStanding(check) === "good_standing").length ?? 0;
  const OverallIcon = overall === "good_standing" ? ShieldCheck : ShieldAlert;

  return (
    <main className="mx-auto max-w-2xl space-y-4 pb-6">
      <header className="sticky top-0 z-20 -mx-3 flex items-center gap-3 border-b border-white/[0.07] bg-background/90 px-3 py-2.5 backdrop-blur-xl sm:-mx-4 sm:px-4">
        <Link to="/settings" aria-label="Back to settings" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] hover:bg-white/[0.08]"><ArrowLeft className="h-4 w-4" /></Link>
        <div className="min-w-0 flex-1"><h1 className="text-base font-semibold">Account status</h1><p className="text-xs text-muted-foreground">Your standing and feature access</p></div>
        <Link to="/dashboard" className="text-xs font-medium text-violet-300 hover:text-violet-200">Dashboard</Link>
      </header>

      <section className="rounded-2xl border border-emerald-400/15 bg-gradient-to-r from-emerald-500/[0.09] via-[#171720] to-violet-500/[0.07] p-4">
        <div className="flex items-center gap-3">
          <div className="relative h-12 w-12 shrink-0">
            {avatar ? <img src={avatar} alt="" className="h-12 w-12 rounded-full border border-white/15 object-cover" /> : <div className="flex h-12 w-12 items-center justify-center rounded-full border border-white/10 bg-violet-500/15 text-base font-bold text-violet-200">{initials}</div>}
            <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full border-2 border-[#171720] bg-emerald-400 text-[#07150d]"><OverallIcon className="h-3 w-3" /></span>
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/45">NEXORA · ACCOUNT HEALTH</p>
            <h2 className="mt-0.5 text-lg font-semibold leading-tight">{loading ? "Checking account…" : standingCopy[overall]}</h2>
            <p className="truncate text-xs text-white/50">{displayName}</p>
          </div>
          <Button variant="outline" size="icon" aria-label="Refresh account health" disabled={loading} onClick={() => void loadHealth()} className="h-9 w-9 shrink-0 border-white/10 bg-white/[0.04]"><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /></Button>
        </div>
        <div className="mt-4 flex items-center justify-between gap-3 border-t border-white/[0.08] pt-3">
          <div><p className="text-[10px] uppercase tracking-wide text-white/45">Areas in good standing</p><p className="mt-0.5 text-sm font-semibold">{loading ? "Checking…" : `${goodStandingCount} of 5`}</p></div>
          <span className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2.5 py-1 text-[11px] font-medium text-emerald-200">{loading ? "Verifying" : standingCopy[overall]}</span>
        </div>
        {error && <p role="alert" className="mt-3 text-xs text-amber-200">{error}</p>}
      </section>

      <section className="space-y-2">
        <div className="flex items-end justify-between gap-2 px-0.5">
          <div><h2 className="text-sm font-semibold">Account checks</h2><p className="mt-0.5 text-xs text-muted-foreground">Tap any area to view its details.</p></div>
          <span className="text-[10px] text-muted-foreground">5 areas</span>
        </div>
        <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#14141B]">
          {loading ? <div className="p-4 text-sm text-muted-foreground">Loading account checks…</div> : (health?.checks ?? []).map((check, index) => {
            const Icon = icons[check.area] ?? ShieldAlert;
            const standing = getStanding(check);
            const featureAccess = getFeatureAccess(check);
            const verification = getVerification(check);
            const paymentVerification = check.payment_verification_status ?? (check.area === "mini_apps_wallet_services" ? "required" : "not_applicable");
            const expanded = expandedArea === check.area;
            const standingColor = standing === "good_standing" ? "text-emerald-300" : standing === "restricted" ? "text-rose-300" : "text-amber-300";
            return <div key={check.area} className={index ? "border-t border-white/[0.07]" : ""}>
              <button type="button" aria-expanded={expanded} onClick={() => setExpandedArea(expanded ? null : check.area)} className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition-colors hover:bg-white/[0.025]">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] text-white/65"><Icon className="h-4 w-4" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-white/90">{check.title}</span>
                  <span className="mt-0.5 block text-[11px] text-white/45">{statusCopy[featureAccess]} <span className="px-1 text-white/20">·</span> {verificationCopy[verification]}</span>
                </span>
                <span className={`shrink-0 text-[10px] font-semibold ${standingColor}`}>{standingCopy[standing]}</span>
                <ChevronDown className={`h-4 w-4 shrink-0 text-white/40 transition-transform ${expanded ? "rotate-180" : ""}`} />
              </button>
              {expanded && <div className="border-t border-white/[0.06] bg-white/[0.018] px-4 py-3 pl-[3.75rem]">
                <p className="text-xs leading-5 text-white/60">{check.description}</p>
                <p className="mt-2 text-xs leading-5 text-white/75">{check.reason || getUserExplanation(check)}</p>
                <div className="mt-2 flex flex-wrap gap-1.5 text-[10px]">
                  <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-1 text-white/60">Feature access: {statusCopy[featureAccess]}</span>
                  {paymentVerification === "required" && <span className="rounded-full border border-amber-400/20 bg-amber-400/[0.07] px-2 py-1 text-amber-200">Payment verification required</span>}
                </div>
                {check.reviewed_at && <p className="mt-2 flex items-center gap-1 text-[10px] text-white/40"><Clock3 className="h-3 w-3" /> Updated {new Date(check.reviewed_at).toLocaleString()}</p>}
              </div>}
            </div>;
          })}
          {!loading && error && <div className="px-4 pb-3 text-xs text-amber-200/80">The five areas could not be loaded. Please refresh later.</div>}
        </div>
      </section>

      <section className="flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-[#14141B] p-3.5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-400/10 text-violet-300"><CircleHelp className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1"><h2 className="text-xs font-semibold">Need help?</h2><p className="mt-0.5 text-[11px] text-white/50">Questions about a decision or feature access?</p></div>
        <Button asChild size="sm" variant="outline" className="h-8 shrink-0 rounded-lg border-white/10 bg-white/[0.03] px-2.5 text-[11px]"><Link to="/help">Get support</Link></Button>
      </section>
      <p className="px-2 text-center text-[10px] leading-4 text-muted-foreground">Good standing is not proof of age or identity. Payouts, payment services and age-restricted features remain subject to their specific verification checks.</p>
    </main>
  );
}
