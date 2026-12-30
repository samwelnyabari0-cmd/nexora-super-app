import { BadgeCheck, BarChart3, Boxes, BriefcaseBusiness, ChevronRight, CircleDollarSign, Gift, Megaphone, Package, ShoppingBag, Sparkles, Store, Wallet } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { MerchantOnboarding } from "@/components/nexora/MerchantOnboarding";
import { BrandMarketplace } from "@/components/nexora/BrandMarketplace";

const destinations = [
  { title: "Creator gifts", description: "Discover creators and support their work with gifts.", to: "/explore", Icon: Gift, tone: "from-fuchsia-500/20 to-violet-500/5", label: "Fan support" },
  { title: "Memberships", description: "Manage your plan, billing period and premium access.", to: "/subscriptions", Icon: Sparkles, tone: "from-violet-500/20 to-indigo-500/5", label: "Recurring income" },
  { title: "Wallet & payouts", description: "Review balances, payment history and payout settings.", to: "/wallet", Icon: Wallet, tone: "from-emerald-500/20 to-teal-500/5", label: "Finance" },
  { title: "Promote content", description: "Set up a promotion for eligible posts and campaigns.", to: "/promote-content", Icon: Megaphone, tone: "from-amber-500/20 to-orange-500/5", label: "Advertising" },
  { title: "Sponsored Pins", description: "Review sponsored placement and campaign tools.", to: "/sponsored-pins", Icon: BarChart3, tone: "from-cyan-500/20 to-blue-500/5", label: "Discovery ads" },
  { title: "Creator marketplace", description: "Connect with brands and explore collaboration opportunities.", to: "/creator-marketplace", Icon: BriefcaseBusiness, tone: "from-pink-500/20 to-rose-500/5", label: "Partnerships" },
] as const;

function ComingSoonCard({ title, description, Icon }: { title: string; description: string; Icon: typeof Store }) {
  return (
    <div className="rounded-xl border border-dashed border-white/10 bg-white/[0.025] p-3" aria-label={`${title}, coming soon`}>
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm font-semibold"><Icon className="h-4 w-4 text-cyan-300" />{title}</span>
        <span className="rounded-full border border-amber-400/20 bg-amber-400/10 px-2 py-0.5 text-[10px] font-medium text-amber-200">Coming soon</span>
      </div>
      <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{description}</p>
    </div>
  );
}

export function BusinessSuite() {
  return (
    <section className="relative isolate space-y-4 overflow-hidden rounded-2xl border border-violet-400/20 bg-[#090914] p-3 text-white shadow-[0_18px_60px_-28px_rgba(139,92,246,0.45)] sm:p-4" aria-labelledby="business-suite-title">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_left,rgba(139,92,246,0.19),transparent_48%),radial-gradient(ellipse_at_bottom_right,rgba(34,211,238,0.10),transparent_42%)]" />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-base font-semibold tracking-tight" id="business-suite-title"><BriefcaseBusiness className="h-5 w-5 text-violet-300" /> Business & Creator Suite</p>
          <p className="mt-1 max-w-xl text-xs leading-relaxed text-slate-300">One command centre for commerce, creator earnings, memberships and paid discovery.</p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2 py-1 text-[10px] font-medium text-emerald-200"><BadgeCheck className="h-3 w-3" /> Nexora economy</span>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {destinations.map(({ title, description, to, Icon, tone, label }) => (
          <Link key={title} to={to} className={`group flex min-h-[116px] min-w-0 flex-col justify-between rounded-xl border border-white/10 bg-gradient-to-br ${tone} p-3 transition hover:-translate-y-0.5 hover:border-white/25 hover:bg-white/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300`}>
            <div className="flex items-start justify-between gap-2">
              <span className="rounded-lg border border-white/10 bg-black/20 p-2"><Icon className="h-4 w-4 text-white" /></span>
              <ChevronRight className="h-4 w-4 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-white" />
            </div>
            <div className="mt-3 min-w-0">
              <span className="text-[9px] font-semibold uppercase tracking-[0.14em] text-slate-300">{label}</span>
              <p className="mt-0.5 text-sm font-semibold text-white">{title}</p>
              <p className="mt-1 line-clamp-2 text-[10px] leading-relaxed text-slate-300">{description}</p>
            </div>
          </Link>
        ))}
      </div>

      <div className="rounded-xl border border-cyan-300/15 bg-white/[0.035] p-3">
        <div className="mb-3 flex items-start gap-2">
          <span className="rounded-lg bg-cyan-300/10 p-2"><ShoppingBag className="h-4 w-4 text-cyan-200" /></span>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold">Merchant storefront</h3>
            <p className="mt-0.5 text-xs text-slate-300">Connect merchant settlements before accepting marketplace payments.</p>
          </div>
        </div>
        <MerchantOnboarding />
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <ComingSoonCard title="Product catalogue" description="Product photos, variants, pricing, stock and digital goods management." Icon={Store} />
          <ComingSoonCard title="Orders & fulfilment" description="Order status, delivery tracking, customer updates, refunds and dispute handling." Icon={Boxes} />
        </div>
        <p className="mt-3 flex items-start gap-2 text-[10px] leading-relaxed text-slate-400"><CircleDollarSign className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-300" /> Merchant fee: 5–7%, default 6%. Paystack processing costs are accounted for separately and are not added as a hidden customer surcharge.</p>
      </div>

      <div className="rounded-xl border border-violet-300/15 bg-white/[0.035] p-3">
        <div className="mb-3 flex items-center gap-2">
          <span className="rounded-lg bg-violet-300/10 p-2"><BriefcaseBusiness className="h-4 w-4 text-violet-200" /></span>
          <div><h3 className="text-sm font-semibold">Brand collaborations</h3><p className="text-xs text-slate-300">Discover creators and partnership opportunities.</p></div>
        </div>
        <BrandMarketplace />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3 text-[10px] text-slate-400">
        <span className="inline-flex items-center gap-1.5"><Package className="h-3.5 w-3.5" /> Real payment and order states only</span>
        <Link to="/wallet" className="font-medium text-violet-200 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300">Open finance centre ↗</Link>
      </div>
    </section>
  );
}
