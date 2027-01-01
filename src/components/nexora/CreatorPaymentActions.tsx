import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { CreditCard, Crown, Gift, Heart, Loader2, Sparkles, Star } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  initCreatorMonetizationPayment,
  verifyCreatorMonetizationPayment,
  getCreatorMonetizationPublicOffer,
} from "@/lib/paystack.functions";
import { useSession } from "@/lib/session";
import { paymentReturnCleanupPath } from "@/lib/payment-return-url";

const creatorGifts = [
  { id: "spark", label: "Spark", amount: 25, icon: Sparkles, note: "A little encouragement" },
  { id: "heart", label: "Heart", amount: 50, icon: Heart, note: "Show some love" },
  { id: "star", label: "Star", amount: 100, icon: Star, note: "Celebrate their work" },
  { id: "crown", label: "Crown", amount: 500, icon: Crown, note: "Stand behind a creator" },
  { id: "galaxy", label: "Galaxy", amount: 1000, icon: Gift, note: "Make a big statement" },
] as const;

const formatKes = (amount: number) =>
  new Intl.NumberFormat("en-KE", { style: "currency", currency: "KES", maximumFractionDigits: 0 }).format(amount);

export function CreatorPaymentActions({ creatorId, showActions = true }: { creatorId: string; showActions?: boolean }) {
  const { user, ready } = useSession();
  const init = useServerFn(initCreatorMonetizationPayment);
  const verify = useServerFn(verifyCreatorMonetizationPayment);
  const loadOffer = useServerFn(getCreatorMonetizationPublicOffer);
  const [busy, setBusy] = useState(false);
  const [selectedGift, setSelectedGift] = useState<string>("star");
  const [customAmount, setCustomAmount] = useState("");
  const [offer, setOffer] = useState<{ tierName: string; monthlyPriceUsd: number } | null>(null);
  const [offerLoading, setOfferLoading] = useState(true);


  useEffect(() => {
    let active = true;
    if (!showActions || !user || user.id === creatorId) {
      setOffer(null);
      setOfferLoading(false);
      return () => { active = false; };
    }

    setOfferLoading(true);
    loadOffer({ data: { creatorId } })
      .then((result) => { if (active) setOffer(result.success ? result.offer : null); })
      .catch(() => { if (active) setOffer(null); })
      .finally(() => { if (active) setOfferLoading(false); });
    return () => { active = false; };
  }, [creatorId, loadOffer, showActions, user?.id]);

  const selected = useMemo(
    () => creatorGifts.find((gift) => gift.id === selectedGift) ?? null,
    [selectedGift],
  );
  const amount = selected ? selected.amount : Number(customAmount);

  useEffect(() => {
    const url = new URL(window.location.href);
    const reference = url.searchParams.get("reference") ?? url.searchParams.get("trxref");
    if (!reference || url.searchParams.get("payment") !== "return") return;

    setBusy(true);
    verify({ data: { reference } })
      .then((result) => {
        if (result.paid) {
          toast.success("Payment verified. Creator earnings have been credited.");
        } else {
          toast.error(result.error ?? "Payment was not completed.");
        }
      })
      .catch(() => toast.error("Could not verify the payment."))
      .finally(() => {
        setBusy(false);
        window.history.replaceState(window.history.state, "", paymentReturnCleanupPath(window.location.href));
      });
  }, [verify]);

  async function start(kind: "tip" | "subscription") {
    if (!user) return toast.error("Sign in to support this creator.");
    if (kind === "subscription" && !offer) return toast.error("This creator has not enabled a monthly membership.");

    if (kind === "tip" && (!Number.isFinite(amount) || amount < 10 || amount > 1_000_000)) {
      return toast.error("Choose a gift or enter an amount between KES 10 and KES 1,000,000.");
    }

    setBusy(true);
    try {
      const result = await init({
        data: {
          creatorId,
          kind,
          ...(kind === "tip" ? { tipAmountKes: amount } : {}),
        },
      });

      if ("error" in result && result.error) {
        toast.error(result.error);
      } else if ("authorizationUrl" in result && result.authorizationUrl) {
        window.location.href = result.authorizationUrl;
      } else {
        toast.error("Could not start the payment.");
      }
    } catch {
      toast.error("Could not start the payment.");
    } finally {
      setBusy(false);
    }
  }

  if (!showActions) return null;

  if (!ready || !user) {
    return <p className="text-xs text-muted-foreground">Sign in to send a creator gift or subscribe.</p>;
  }

  if (user.id === creatorId) {
    return <p className="text-xs text-muted-foreground">Your creator support options appear to other users.</p>;
  }

  return (
    <section aria-label="Creator gifts and subscriptions" className="space-y-3 rounded-2xl border border-white/10 bg-gradient-to-br from-violet-500/[0.09] via-background to-fuchsia-500/[0.06] p-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-500/15 text-violet-300">
            <Gift className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold">Send a creator gift</h3>
            <p className="text-[11px] text-muted-foreground">One-time support, paid securely in KES.</p>
          </div>
        </div>
        <span className="rounded-full border border-violet-400/20 px-2 py-1 text-[10px] font-medium text-violet-300">Fan support</span>
      </div>

      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        {creatorGifts.map((gift) => {
          const Icon = gift.icon;
          const active = selectedGift === gift.id;
          return (
            <button
              key={gift.id}
              type="button"
              aria-pressed={active}
              disabled={busy}
              onClick={() => { setSelectedGift(gift.id); setCustomAmount(""); }}
              className={`flex min-w-0 flex-col items-center gap-1 rounded-xl border px-2 py-3 text-center transition-colors disabled:opacity-60 ${active ? "border-violet-400/70 bg-violet-500/15 shadow-[0_0_20px_rgba(139,92,246,0.12)]" : "border-white/10 bg-background/60 hover:border-violet-400/40"}`}
            >
              <Icon className={`h-5 w-5 ${active ? "text-violet-300" : "text-muted-foreground"}`} />
              <span className="text-xs font-semibold">{gift.label}</span>
              <span className="text-[10px] tabular-nums text-muted-foreground">{formatKes(gift.amount)}</span>
            </button>
          );
        })}
      </div>

      {selected && <p className="text-[11px] text-muted-foreground">{selected.note}. Your selected support is {formatKes(selected.amount)}.</p>}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-pressed={!selected}
          disabled={busy}
          onClick={() => setSelectedGift("")}
          className={`rounded-lg border px-3 py-2 text-xs font-medium ${!selected ? "border-violet-400/60 bg-violet-500/10 text-violet-200" : "border-white/10 text-muted-foreground"}`}
        >
          Custom amount
        </button>
        {!selected && (
          <label className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-white/10 bg-background/70 px-3">
            <span className="text-xs text-muted-foreground">KES</span>
            <input
              aria-label="Custom creator gift amount in KES"
              inputMode="numeric"
              value={customAmount}
              onChange={(event) => setCustomAmount(event.target.value.replace(/[^\d]/g, ""))}
              placeholder="Enter amount"
              className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none"
            />
          </label>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={busy || !Number.isFinite(amount) || amount < 10 || amount > 1_000_000} onClick={() => void start("tip")}>
          {busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Gift className="mr-1 h-3.5 w-3.5" />}
          Send {selected ? selected.label : "gift"} · {formatKes(Number.isFinite(amount) ? amount : 0)}
        </Button>
        {offer && <Button type="button" size="sm" variant="outline" disabled={busy || offerLoading} onClick={() => void start("subscription")}>
          <Star className="mr-1 h-3.5 w-3.5" /> Join for one month · {new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(offer.monthlyPriceUsd)}
        </Button>}
      </div>

      {offerLoading && <p className="text-[11px] text-muted-foreground">Checking membership availability…</p>}
      {offer && <p className="text-[11px] text-muted-foreground">{offer.tierName} is billed in KES at checkout. Each payment grants one month; renewals are manual and no automatic charge is made.</p>}
      {!offerLoading && !offer && <p className="text-[11px] text-muted-foreground">Monthly memberships are not enabled by this creator yet. Gifts are still available.</p>}
      <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
        <CreditCard className="h-3 w-3 shrink-0" /> Secure Paystack checkout.
      </p>
    </section>
  );
}
