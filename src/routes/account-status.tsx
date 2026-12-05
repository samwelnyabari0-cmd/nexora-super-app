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
  not_required: "No extra verification needed",
  verified: "Verified",
  required: "Verification required",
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
      case "content_messages": return "You can use everyday posting, messaging and interactions while your account remains in good standing.";
      case "recommendations_discovery": return "Your posts can be considered for Feed, Search and Explore recommendations based on relevance and quality.";
      case "monetization_wallet": return "Complete creator and payout checks before earning or withdrawing money.";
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
            <h2 className="mt-1 text-lg font-semibold leading-tight">{loading ? "Checking account status…" : standingCopy[overall]}</h2>
            <p className="mt-1 truncate text-xs text-white/55">{displayName}</p>
          </div>
          <Button variant="outline" size="icon" aria-label="Refresh account health" disabled={loading} onClick={() => void loadHealth()} className="shrink-0 border-white/10 bg-white/[0.04]"><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /></Button>
        </div>
        <p className="mt-4 text-sm leading-6 text-white/75">
          {error || (overall === "good_standing"
            ? "Your account starts in good standing. Everyday posting, messaging, discovery and ordinary Mini-App access are available. Payouts, payment services and age-restricted features have separate verification checks."
            : overall === "restricted"
              ? "At least one feature area has an active restriction decision. Review the details below."
              : "At least one feature area is currently under review. Automated signals are not proof of a violation.")}
        </p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <div className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5"><p className="text-[10px] uppercase tracking-wide text-white/45">Overall standing</p><p className="mt-1 text-sm font-semibold">{loading ? "Checking…" : standingCopy[overall]}</p></div>
          <div className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5"><p className="text-[10px] uppercase tracking-wide text-white/45">Areas in good standing</p><p className="mt-1 text-sm font-semibold">{loading ? "—" : `${goodStandingCount} of 5`}</p></div>
        </div>
      </section>

      <section className="space-y-3">
        <div><h2 className="text-sm font-semibold">Account checks</h2><p className="mt-1 text-xs text-muted-foreground">Every account starts in good standing. Specific features can still require age, identity or payment verification. Automated signals can request review, but do not automatically ban or restrict your account.</p></div>
        <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#14141B]">
          {loading ? <div className="p-5 text-sm text-muted-foreground">Loading account checks…</div> : (health?.checks ?? []).map((check, index) => {
            const Icon = icons[check.area] ?? ShieldAlert;
            const standing = getStanding(check);
            const featureAccess = getFeatureAccess(check);
            const verification = getVerification(check);
            const paymentVerification = check.payment_verification_status ?? (check.area === "mini_apps_wallet_services" ? "required" : "not_applicable");
            return <div key={check.area} className={`flex items-start gap-3 p-4 ${index ? "border-t border-white/[0.06]" : ""}`}>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] text-white/65"><Icon className="h-[18px] w-[18px]" /></span>
              <div className="min-w-0 flex-1"><p className="text-sm font-medium">{check.title}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{check.description}</p>
                <div className="mt-2 flex flex-wrap gap-1.5 text-[10px]">
                  <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-1 text-white/65">Feature access: {statusCopy[featureAccess]}</span>
                  <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-1 text-white/65">{verificationCopy[verification]}</span>
                  {paymentVerification === "required" && <span className="rounded-full border border-amber-400/20 bg-amber-400/[0.07] px-2 py-1 text-amber-200">Payment checks required</span>}
                </div>
                <p className="mt-2 rounded-lg border border-white/[0.07] bg-white/[0.03] p-2 text-xs leading-5 text-white/65">{check.reason || getUserExplanation(check)}</p>
                {check.reviewed_at && <p className="mt-2 flex items-center gap-1 text-[10px] text-white/40"><Clock3 className="h-3 w-3" /> Updated {new Date(check.reviewed_at).toLocaleString()}</p>}
              </div>
              <span className={`shrink-0 rounded-full border px-2 py-1 text-[10px] font-medium ${standing === "good_standing" ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-200" : statusStyle[standing]}`}>{standingCopy[standing]}</span>
            </div>;
          })}
          {!loading && error && <div className="p-4 text-xs text-amber-200/80">The five areas could not be loaded. Please refresh later.</div>}
        </div>
      </section>

      <section className="rounded-2xl border border-white/[0.08] bg-[#14141B] p-4">
        <div className="flex items-start gap-3"><CircleHelp className="mt-0.5 h-5 w-5 shrink-0 text-violet-300" /><div><h2 className="text-sm font-semibold">Need help with an account decision?</h2><p className="mt-1 text-xs leading-5 text-muted-foreground">Contact Nexora Support if you have questions about a feature limit, content decision, wallet access or account safety.</p><Button asChild className="mt-3 h-9 rounded-xl"><Link to="/help">Visit Help & Support</Link></Button></div></div>
      </section>

      <p className="text-center text-[11px] leading-5 text-muted-foreground">Good standing is the starting point, not proof of age or identity. Age-restricted features, creator payouts and external Paystack / M-Pesa services remain gated until their specific verification checks pass.</p>
    </main>
  );
}
