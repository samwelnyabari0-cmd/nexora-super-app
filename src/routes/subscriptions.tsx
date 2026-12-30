import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  Check,
  Crown,
  Lock,
  Shield,
  Sparkles,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader, Panel } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { useSession } from "@/lib/session";
import { supabase } from "@/integrations/supabase/client";
import { initSubscriptionPayment } from "@/lib/paystack.functions";
import { verifySubscriptionPayment } from "@/lib/subscription.functions";
import { SUBSCRIPTION_PRODUCTS } from "@/lib/products";

export const Route = createFileRoute("/subscriptions")({
  head: () => ({
    meta: [
      { title: "Subscriptions — NEXORA" },
      {
        name: "description",
        content: "Compare NEXORA Free, Pro and Studio plans.",
      },
    ],
  }),
  component: Subscriptions,
});

const freeFeatures = [
  "Browse photos, Shorts, Reels and long-form videos",
  "Daily uploads: 3 files on Personal or 7 on a free Creator/Business profile",
  "Storage: 2GB Personal or 10GB Creator/Business profile",
  "Maximum file size: 500MB Personal or 2GB Creator/Business profile",
  "Long-form videos up to 10 minutes Personal or 30 minutes Creator/Business",
  "Creator Forge decks up to 6 media items",
  "1 collaborator, 1 hotspot and up to 5 hashtags",
];

const proFeatures = [
  "Everything in Free, with 15 media uploads per day",
  "50GB account media storage",
  "Uploads up to 5GB per file",
  "Long-form videos up to 60 minutes",
  "Creator Forge Edits mode and precision filter-intensity controls",
  "Creator Forge decks up to 15 media items",
  "Up to 5 collaborators, 5 hotspots and 15 hashtags",
  "AI video generation — Coming Soon; not yet available on any plan",
  "10% platform commission on eligible creator earnings (Pro)",
];

const studioFeatures = [
  "Everything in Pro, with 30 media uploads per day",
  "250GB account media storage",
  "Uploads up to 10GB per file",
  "No Studio plan-level long-form duration cap",
  "Advanced Creator Studio timeline, voiceover and audio-mix workspace",
  "Creator Forge decks up to 30 media items",
  "Unlimited collaborators and hotspots; up to 30 hashtags",
  "Studio Channel and Ad creation formats",
  "AI video generation — Coming Soon; not yet available on any plan",
  "5% platform commission on eligible creator earnings (Studio)",
];

type Tier = "free" | "pro" | "studio";

function resolveCurrentTier(user: ReturnType<typeof useSession>["user"]): Tier {
  if (!user) return "free";
  const metadata = user.app_metadata ?? {};
  const tier = metadata.subscription_tier ?? metadata.plan;
  const expiry = metadata.subscription_expires_at;
  if (
    (tier === "pro" || tier === "studio") &&
    typeof expiry === "string" &&
    Number.isFinite(Date.parse(expiry)) &&
    Date.parse(expiry) > Date.now()
  ) {
    return tier;
  }
  return "free";
}

function formatExpiry(value: string | null) {
  if (!value) return null;
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
  }).format(new Date(value));
}

function Subscriptions() {
  const { user } = useSession();
  const userId = user?.id;
  const [loading, setLoading] = useState<Tier | null>(null);
  const [activeTier, setActiveTier] = useState<Tier>(() => resolveCurrentTier(user));
  const [expiresAt, setExpiresAt] = useState<string | null>(() => {
    const value = user?.app_metadata?.subscription_expires_at;
    return typeof value === "string" ? value : null;
  });
  const [verifyingReturn, setVerifyingReturn] = useState(false);
  const [paymentNotice, setPaymentNotice] = useState<string | null>(null);

  useEffect(() => {
    setActiveTier(resolveCurrentTier(user));
    const value = user?.app_metadata?.subscription_expires_at;
    setExpiresAt(typeof value === "string" ? value : null);
  }, [user]);

  useEffect(() => {
    if (!expiresAt) return;
    const expiryTime = Date.parse(expiresAt);
    if (!Number.isFinite(expiryTime)) return;
    const remaining = expiryTime - Date.now();
    if (remaining <= 0) {
      setActiveTier("free");
      return;
    }
    const timer = window.setTimeout(() => setActiveTier("free"), remaining + 50);
    return () => window.clearTimeout(timer);
  }, [expiresAt]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("paystack") !== "return" && !params.has("reference") && !params.has("trxref")) {
      return;
    }

    const reference = params.get("reference") ?? params.get("trxref");
    params.delete("paystack");
    params.delete("reference");
    params.delete("trxref");
    const cleanQuery = params.toString();
    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ""}${window.location.hash}`,
    );

    if (!reference) {
      setPaymentNotice("Checkout returned without a payment reference. If you completed payment, contact support before trying again.");
      return;
    }
    if (!userId) {
      setPaymentNotice("Sign in to the same NEXORA account to confirm your payment.");
      return;
    }

    let cancelled = false;
    setVerifyingReturn(true);
    setPaymentNotice("Confirming your Paystack payment securely…");
    void verifySubscriptionPayment({ data: { reference } })
      .then(async (result) => {
        if (cancelled) return;
        if (!result.paid) {
          setPaymentNotice(result.error ?? "Payment has not been confirmed yet.");
          return;
        }
        setActiveTier(result.tier);
        setExpiresAt(result.expiresAt);
        setPaymentNotice(`Your ${result.tier === "studio" ? "Studio" : "Pro"} plan is active.`);
        toast.success("NEXORA subscription activated.");
        await supabase.auth.refreshSession();
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : "Payment confirmation failed.";
        setPaymentNotice(message);
        toast.error(message);
      })
      .finally(() => {
        if (!cancelled) setVerifyingReturn(false);
      });

    return () => {
      cancelled = true;
    };
  }, [userId]);

  async function subscribe(tier: "pro" | "studio") {
    if (!user) {
      toast.error("Sign in before choosing a subscription.");
      return;
    }
    setLoading(tier);
    try {
      const result = await initSubscriptionPayment({ data: { tier } });
      if ("error" in result) {
        toast.error(result.error);
        return;
      }
      if (result.authorizationUrl) {
        window.location.assign(result.authorizationUrl);
      } else {
        toast.error("Checkout could not be opened.");
      }
    } catch {
      toast.error("Unable to start checkout. Please try again.");
    } finally {
      setLoading(null);
    }
  }

  const pro = SUBSCRIPTION_PRODUCTS.find((product) => product.id === "pro");
  const studio = SUBSCRIPTION_PRODUCTS.find((product) => product.id === "studio");

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-10">
      <PageHeader
        title="Upgrade your NEXORA experience"
        subtitle="Unlock more tools. Create more. Grow faster."
      />

      <Panel className="relative overflow-hidden border-primary/25 bg-gradient-to-br from-violet-950/45 via-card to-cyan-950/25">
        <div className="pointer-events-none absolute -right-12 -top-16 h-48 w-48 rounded-full bg-cyan-400/10 blur-3xl" />
        <div className="relative flex items-start gap-3">
          <div className="rounded-2xl border border-cyan-400/20 bg-cyan-400/10 p-3">
            <Crown className="h-6 w-6 text-cyan-300" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Creator-first monetization</p>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              Start free and unlock better creator tools, analytics and lower platform cuts as you grow.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full border border-emerald-400/25 bg-emerald-400/10 px-3 py-1 font-medium text-emerald-300">
                Current plan: {activeTier === "studio" ? "Studio" : activeTier === "pro" ? "Pro" : "Free"}
              </span>
              {activeTier !== "free" && expiresAt && (
                <span className="text-muted-foreground">
                  Access ends {formatExpiry(expiresAt)}
                </span>
              )}
            </div>
          </div>
        </div>
      </Panel>

      {paymentNotice && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-2xl border border-primary/25 bg-primary/5 px-4 py-3 text-sm"
        >
          <div className="flex items-center gap-2">
            {verifyingReturn && <span className="h-2 w-2 animate-pulse rounded-full bg-cyan-400" />}
            <span>{paymentNotice}</span>
          </div>
        </div>
      )}

      <div className="grid items-stretch gap-4 lg:grid-cols-3">
        <PlanCard
          name="Free"
          price="$0"
          description="Explore NEXORA and start publishing photos and videos."
          platformCut="15% platform commission"
          features={freeFeatures}
          current={activeTier === "free"}
          button={
            <Button className="w-full" variant="outline" disabled={activeTier === "free"}>
              {activeTier === "free" ? "Current plan" : "Included with NEXORA"}
            </Button>
          }
        />

        {pro && (
          <PlanCard
            name="Pro"
            price={`$${(pro.priceInCents / 100).toFixed(2)}`}
            description="More publishing capacity and precision creator controls."
            platformCut="10% platform commission"
            features={proFeatures}
            popular
            current={activeTier === "pro"}
            button={
              <Button
                className="w-full"
                onClick={() => void subscribe("pro")}
                disabled={loading !== null || activeTier === "studio"}
              >
                {loading === "pro" ? "Opening checkout…" : activeTier === "studio" ? "Included in Studio" : activeTier === "pro" ? "Renew Pro" : "Choose Pro"}
                {loading !== "pro" && activeTier !== "studio" && (
                  <ArrowRight className="ml-2 h-4 w-4" />
                )}
              </Button>
            }
          />
        )}

        {studio && (
          <PlanCard
            name="Studio"
            price={`$${(studio.priceInCents / 100).toFixed(2)}`}
            description="Maximum publishing capacity and advanced creator production tools."
            platformCut="5% platform commission"
            features={studioFeatures}
            featured
            current={activeTier === "studio"}
            button={
              <Button
                className="w-full"
                onClick={() => void subscribe("studio")}
                disabled={loading !== null}
              >
                {loading === "studio" ? "Opening checkout…" : activeTier === "studio" ? "Renew Studio" : activeTier === "pro" ? "Upgrade to Studio" : "Choose Studio"}
                {loading !== "studio" && (
                  <ArrowRight className="ml-2 h-4 w-4" />
                )}
              </Button>
            }
          />
        )}
      </div>

      <p className="mx-auto max-w-3xl text-center text-xs text-muted-foreground">
        Pro and Studio are one-month plans paid manually through Paystack, not automatic renewals. Paying again extends the current period by one month. If the period ends without another payment, paid features lock and the account returns to its free Personal or Creator limits.
      </p>

      <div className="flex items-start justify-center gap-2 px-4 text-center text-xs text-muted-foreground">
        <Shield className="mt-0.5 h-4 w-4 shrink-0" />
        <p>
          Checkout is handled securely by Paystack. Available payment methods depend on your location and checkout options. Your final charge is calculated and displayed in KES at checkout.
        </p>
      </div>

      <p className="text-center text-xs text-muted-foreground">
        Subscription benefits are granted only after server-side payment verification. The subscription period controls paid access; daily upload allowances continue to reset each day.
      </p>
    </div>
  );
}

function PlanCard({
  name,
  price,
  description,
  platformCut,
  features,
  button,
  featured = false,
  popular = false,
  current = false,
}: {
  name: string;
  price: string;
  description: string;
  platformCut: string;
  features: string[];
  button: React.ReactNode;
  featured?: boolean;
  popular?: boolean;
  current?: boolean;
}) {
  return (
    <article
      className={`relative flex h-full flex-col rounded-3xl border p-5 transition-all duration-200 hover:-translate-y-0.5 ${
        featured
          ? "border-cyan-400/45 bg-gradient-to-b from-slate-950 via-slate-950 to-indigo-950/60 shadow-xl shadow-cyan-950/20"
          : popular
            ? "border-violet-400/35 bg-gradient-to-b from-violet-950/25 to-card"
            : "border-border bg-card"
      } ${current ? "ring-1 ring-emerald-400/35" : ""}`}
    >
      {(featured || popular || current) && (
        <div className="absolute right-4 top-4 flex flex-wrap justify-end gap-1.5">
          {current && (
            <span className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-emerald-300">
              Active
            </span>
          )}
          {featured && (
            <span className="inline-flex items-center gap-1 rounded-full border border-cyan-400/30 bg-cyan-400/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-cyan-200">
              <Sparkles className="h-3 w-3" />
              Creator Plus
            </span>
          )}
          {popular && !current && (
            <span className="rounded-full border border-violet-400/30 bg-violet-400/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-violet-200">
              Popular
            </span>
          )}
        </div>
      )}

      <div className="mb-3 pr-24">
        <h2 className="flex items-center gap-2 font-display text-xl font-bold">
          {name}
          {featured && <Sparkles className="h-4 w-4 text-cyan-400" />}
        </h2>
        <p className="mt-3 text-3xl font-extrabold tracking-tight">
          {price}
          <span className="ml-1 text-xs font-normal text-muted-foreground">/ month</span>
        </p>
        <p className="mt-2 min-h-10 text-sm text-muted-foreground">{description}</p>
      </div>

      <div className="mb-4 inline-flex w-fit items-center gap-2 rounded-xl border border-border/70 bg-background/50 px-3 py-2 text-xs font-semibold">
        <Zap className="h-3.5 w-3.5 text-accent" />
        {platformCut}
      </div>

      <ul className="mb-6 flex-1 space-y-3 border-t border-border/70 pt-4 text-sm">
        {features.map((feature) => (
          <li key={feature} className="flex items-start gap-2 text-muted-foreground">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
            <span>{feature}</span>
          </li>
        ))}
      </ul>

      {button}

      {current && (
        <p className="mt-3 flex items-center justify-center gap-1 text-[11px] text-muted-foreground">
          <Lock className="h-3 w-3" />
          {name === "Free" ? "No payment required" : "Subscription verified"}
        </p>
      )}
    </article>
  );
}
