import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { BadgeCheck, Clock3, Crown, Loader2, Save, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  getCreatorMonetizationSettings,
  saveCreatorMonetizationSettings,
  submitCreatorMonetizationApplication,
} from "@/lib/paystack.functions";
import { useSession } from "@/lib/session";

type Snapshot = {
  success: true;
  isCreator: boolean;
  kycVerified: boolean;
  applicationStatus: "pending" | "approved" | "rejected" | "suspended" | null;
  submittedAt: string | null;
  reviewNote: string | null;
  settings: { tierName: string; monthlyPriceUsd: number; isEnabled: boolean } | null;
  activeMembers: number;
};

export function CreatorMonetizationSettings() {
  const { user, ready } = useSession();
  const load = useServerFn(getCreatorMonetizationSettings);
  const apply = useServerFn(submitCreatorMonetizationApplication);
  const save = useServerFn(saveCreatorMonetizationSettings);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [tierName, setTierName] = useState("Supporter");
  const [monthlyPrice, setMonthlyPrice] = useState("4.99");
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    let active = true;
    if (!ready || !user) {
      setLoading(false);
      return () => { active = false; };
    }

    setLoading(true);
    load({ data: {} })
      .then((result) => {
        if (!active) return;
        if (!result.success) {
          setLoadError(result.error);
          return;
        }
        setSnapshot(result);
        setTierName(result.settings?.tierName ?? "Supporter");
        setMonthlyPrice(String(result.settings?.monthlyPriceUsd ?? 4.99));
        setEnabled(Boolean(result.settings?.isEnabled) && result.kycVerified);
        setLoadError("");
      })
      .catch((error) => {
        if (active) setLoadError(error instanceof Error ? error.message : "Could not load monetization settings.");
      })
      .finally(() => { if (active) setLoading(false); });

    return () => { active = false; };
  }, [load, ready, user?.id]);

  async function refresh() {
    const result = await load({ data: {} });
    if (!result.success) throw new Error(result.error);
    setSnapshot(result);
    setTierName(result.settings?.tierName ?? "Supporter");
    setMonthlyPrice(String(result.settings?.monthlyPriceUsd ?? 4.99));
    setEnabled(Boolean(result.settings?.isEnabled) && result.kycVerified);
    setLoadError("");
  }

  async function submitApplication() {
    setBusy(true);
    try {
      const result = await apply({ data: {} });
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      toast.success(result.status === "pending" ? "Your application is awaiting review." : "Your application status is up to date.");
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not submit your application.");
    } finally {
      setBusy(false);
    }
  }

  async function savePlan() {
    setBusy(true);
    try {
      const result = await save({
        data: {
          tierName,
          monthlyPriceUsd: Number(monthlyPrice),
          isEnabled: enabled,
        },
      });
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      toast.success(enabled ? "Your fan membership offer is live." : "Your fan membership offer is saved and paused.");
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save your membership offer.");
    } finally {
      setBusy(false);
    }
  }

  if (!ready || loading) {
    return <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading membership settings…</div>;
  }
  if (!user) return null;
  if (loadError || !snapshot) {
    return <div className="mt-3 rounded-lg border border-rose-400/20 bg-rose-400/5 p-3 text-xs text-muted-foreground">
      <p>{loadError || "Membership settings are unavailable."}</p>
      <Button type="button" size="sm" variant="outline" className="mt-2" onClick={() => { setLoading(true); void refresh().catch((error) => setLoadError(error instanceof Error ? error.message : "Could not reload settings.")).finally(() => setLoading(false)); }}>Retry</Button>
    </div>;
  }
  if (!snapshot.isCreator) {
    return <p className="mt-3 text-xs text-muted-foreground">Fan memberships are available to creator accounts.</p>;
  }

  if (snapshot.applicationStatus !== "approved") {
    const pending = snapshot.applicationStatus === "pending";
    const suspended = snapshot.applicationStatus === "suspended";
    return (
      <div className="mt-3 rounded-xl border border-violet-300/15 bg-violet-400/[0.04] p-3">
        <div className="flex items-center gap-2">
          {pending ? <Clock3 className="h-4 w-4 text-amber-300" /> : suspended ? <ShieldCheck className="h-4 w-4 text-rose-300" /> : <Crown className="h-4 w-4 text-violet-300" />}
          <p className="text-xs font-semibold">{pending ? "Application under review" : suspended ? "Monetization is suspended" : snapshot.applicationStatus === "rejected" ? "Application needs another review" : "Enable fan memberships"}</p>
        </div>
        {pending ? (
          <p className="mt-2 text-xs text-muted-foreground">Your application was submitted. Fan memberships become available after NEXORA reviews your verified creator and age-assurance status.</p>
        ) : suspended ? (
          <p className="mt-2 text-xs text-muted-foreground">{snapshot.reviewNote || "Contact NEXORA Support for the next steps."}</p>
        ) : (
          <>
            <p className="mt-2 text-xs text-muted-foreground">Apply to offer a paid monthly membership to supporters. Verified KYC and 18+ age assurance are required before review.</p>
            {snapshot.reviewNote && <p className="mt-2 text-xs text-muted-foreground">Previous review: {snapshot.reviewNote}</p>}
            {!snapshot.kycVerified && <p className="mt-2 text-xs text-amber-200">Complete verified KYC and 18+ age assurance before applying.</p>}
            <Button type="button" size="sm" className="mt-3" disabled={busy || !snapshot.kycVerified} onClick={() => void submitApplication()}>
              {busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <BadgeCheck className="mr-1 h-3.5 w-3.5" />}
              {snapshot.applicationStatus === "rejected" ? "Reapply for review" : "Apply for monetization"}
            </Button>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="mt-3 rounded-xl border border-violet-300/15 bg-violet-400/[0.04] p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2"><BadgeCheck className="h-4 w-4 text-emerald-300" /><p className="text-xs font-semibold">Fan membership plan</p></div>
        <span className="rounded-full border border-emerald-300/20 px-2 py-1 text-[10px] text-emerald-200">{enabled ? "LIVE" : "PAUSED"}</span>
      </div>
      <p className="mt-1 text-[11px] text-muted-foreground">{snapshot.activeMembers} active member{snapshot.activeMembers === 1 ? "" : "s"}</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <label className="grid gap-1 text-xs text-muted-foreground">
          Membership name
          <input value={tierName} onChange={(event) => setTierName(event.target.value)} maxLength={60} className="rounded-lg border border-white/10 bg-background/70 px-3 py-2 text-sm text-foreground outline-none focus:border-violet-400/60" placeholder="Supporter" />
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          Monthly price (USD)
          <input type="number" inputMode="decimal" min="2.99" max="49.99" step="0.01" value={monthlyPrice} onChange={(event) => setMonthlyPrice(event.target.value)} className="rounded-lg border border-white/10 bg-background/70 px-3 py-2 text-sm text-foreground outline-none focus:border-violet-400/60" />
        </label>
      </div>
      {!snapshot.kycVerified && <p className="mt-2 text-[11px] text-amber-200">Your verified KYC or 18+ age assurance is not current. The public offer is hidden until verification is restored; you can still save this plan as paused.</p>}
      <label className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
        <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} className="h-4 w-4 accent-violet-500" />
        Make this membership available on my profile
      </label>
      <Button type="button" size="sm" className="mt-3" disabled={busy || (enabled && !snapshot.kycVerified) || !tierName.trim() || Number(monthlyPrice) < 2.99 || Number(monthlyPrice) > 49.99 || !Number.isFinite(Number(monthlyPrice))} onClick={() => void savePlan()}>
        {busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Save className="mr-1 h-3.5 w-3.5" />}
        Save membership plan
      </Button>
      <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">KES conversion is calculated at checkout using the audited exchange rate. Each successful payment grants one month of access; supporters renew manually. No automatic recurring charge is made.</p>
    </div>
  );
}
