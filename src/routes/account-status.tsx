import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo } from "react";
import {
  ArrowLeft, BadgeCheck, CheckCircle2, CircleHelp, Clock3, ShieldAlert,
  ShieldCheck, Wallet, Compass, MessageSquareText, Smartphone, Users,
} from "lucide-react";
import { useSession } from "@/lib/session";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/account-status")({
  head: () => ({
    meta: [
      { title: "Account status — NEXORA" },
      { name: "description", content: "Review your Nexora account standing and available safety checks." },
    ],
  }),
  component: AccountStatus,
});

const checks = [
  { title: "Content & messages", description: "Content removals, messaging limits and interaction restrictions.", icon: MessageSquareText },
  { title: "Recommendations & discovery", description: "Eligibility for feed, search and discovery recommendations.", icon: Compass },
  { title: "Monetization & wallet", description: "Creator monetization eligibility and payout standing.", icon: Wallet },
  { title: "Mini-Apps & wallet services", description: "Mini-App access and Paystack / M-Pesa service availability.", icon: Smartphone },
  { title: "Age & safety settings", description: "Age-related protections and account safety controls.", icon: Users },
];

function AccountStatus() {
  const { user } = useSession();
  const metadata = (user?.user_metadata ?? {}) as Record<string, unknown>;
  const displayName = String(metadata.display_name ?? metadata.full_name ?? user?.email?.split("@")[0] ?? "Nexora creator");
  const avatar = typeof metadata.avatar_url === "string" ? metadata.avatar_url : null;
  const initials = useMemo(() => displayName.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "N", [displayName]);

  return (
    <main className="mx-auto max-w-2xl space-y-5 pb-10">
      <header className="sticky top-0 z-20 -mx-3 flex items-center gap-3 border-b border-white/[0.07] bg-background/90 px-3 py-3 backdrop-blur-xl sm:-mx-4 sm:px-4">
        <Link to="/settings" aria-label="Back to settings" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] hover:bg-white/[0.08]"><ArrowLeft className="h-4 w-4" /></Link>
        <div className="min-w-0 flex-1"><h1 className="text-base font-semibold">Account status</h1><p className="text-xs text-muted-foreground">Your account standing and feature access</p></div>
        <Link to="/dashboard" className="text-xs font-medium text-violet-300 hover:text-violet-200">Dashboard</Link>
      </header>

      <section className="rounded-2xl border border-amber-400/20 bg-gradient-to-br from-amber-500/[0.10] via-[#171720] to-[#14141B] p-4 sm:p-5">
        <div className="flex items-center gap-3">
          <div className="relative h-16 w-16 shrink-0">
            {avatar ? <img src={avatar} alt="" className="h-16 w-16 rounded-full border border-white/15 object-cover" /> : <div className="flex h-16 w-16 items-center justify-center rounded-full border border-white/10 bg-violet-500/15 text-lg font-bold text-violet-200">{initials}</div>}
            <span className="absolute -bottom-1 -right-1 flex h-7 w-7 items-center justify-center rounded-full border-2 border-[#171720] bg-amber-400 text-[#241700]"><ShieldAlert className="h-4 w-4" /></span>
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium uppercase tracking-[0.12em] text-amber-200/80">Account health</p>
            <h2 className="mt-1 text-lg font-semibold leading-tight">Status checks are not fully connected</h2>
            <p className="mt-1 truncate text-xs text-white/55">{displayName}</p>
          </div>
        </div>
        <p className="mt-4 text-sm leading-6 text-white/75">Nexora does not yet have a complete account-restrictions and eligibility record to confirm whether every feature is clear. This screen will show verified decisions here when that system is available.</p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <div className="rounded-xl border border-amber-300/15 bg-amber-400/[0.07] px-3 py-2.5"><p className="text-[10px] uppercase tracking-wide text-amber-100/65">Restrictions</p><p className="mt-1 text-sm font-semibold text-amber-100">Not verified</p></div>
          <div className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5"><p className="text-[10px] uppercase tracking-wide text-white/45">Health areas</p><p className="mt-1 text-sm font-semibold">5 checks pending</p></div>
        </div>
      </section>

      <section className="space-y-3">
        <div><h2 className="text-sm font-semibold">Account checks</h2><p className="mt-1 text-xs text-muted-foreground">These areas are listed for visibility; their eligibility status is not currently verified by Nexora.</p></div>
        <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#14141B]">
          {checks.map(({ title, description, icon: Icon }, index) => (
            <div key={title} className={`flex items-center gap-3 p-4 ${index ? "border-t border-white/[0.06]" : ""}`}>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] text-white/65"><Icon className="h-[18px] w-[18px]" /></span>
              <div className="min-w-0 flex-1"><p className="text-sm font-medium">{title}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{description}</p></div>
              <span className="shrink-0 rounded-full border border-white/10 bg-white/[0.04] px-2 py-1 text-[10px] font-medium text-white/55">Not checked</span>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-white/[0.08] bg-[#14141B] p-4">
        <div className="flex items-start gap-3"><CircleHelp className="mt-0.5 h-5 w-5 shrink-0 text-violet-300" /><div><h2 className="text-sm font-semibold">Need help with an account decision?</h2><p className="mt-1 text-xs leading-5 text-muted-foreground">Contact Nexora Support if you have questions about a feature limit, content decision, wallet access or account safety.</p><Button asChild className="mt-3 h-9 rounded-xl"><Link to="/help">Visit Help & Support</Link></Button></div></div>
      </section>

      <p className="text-center text-[11px] leading-5 text-muted-foreground">A missing status record does not mean a restriction exists or that a feature is approved. Nexora will only show a green restored or eligible status when it can verify that result.</p>
    </main>
  );
}
