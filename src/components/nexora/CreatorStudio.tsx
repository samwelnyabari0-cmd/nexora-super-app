import { useEffect, useState } from "react";
import { useWorkspace } from "@/features/core/workspace";
import { Link } from "@tanstack/react-router";
import { BarChart3, CalendarClock, CircleDollarSign, Crown, Gauge, Gift, MessageSquare, Pin, PlaySquare, Radio, Settings2, Wallet, Zap } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import { PlatformSafetyControls } from "@/components/nexora/PlatformSafetyControls";
import { supabase } from "@/integrations/supabase/client";
import { isValidKenyanMpesaNumber, normalizeKenyanMpesaNumber } from "@/lib/kenyan-mpesa";

const tools = [
  ["Performance dashboard", "Views, watch time, engagement and audience growth", BarChart3],
  ["Format analytics", "Shorts, photo posts and long-form breakdowns", PlaySquare],
  ["Audience insights", "Engagement activity, watch time and evidence-based posting hours", Gauge],
  ["Draft & publishing workflow", "Create, edit, preview and publish all formats", CalendarClock],
] as const;

export function CreatorStudio() {
  const { drafts } = useWorkspace();
  const [dmSorting, setDmSorting] = useState(true);
  const [subscriberComments, setSubscriberComments] = useState(false);
  const [pinnedRow, setPinnedRow] = useState(true);
  const [showPayoutForm, setShowPayoutForm] = useState(false);
  const [mpesaPhone, setMpesaPhone] = useState("");
  const [confirmMpesaPhone, setConfirmMpesaPhone] = useState("");
  const [confirmPayoutNumber, setConfirmPayoutNumber] = useState(false);
  const [savingPayoutMethod, setSavingPayoutMethod] = useState(false);
  const [loadingPayoutMethod, setLoadingPayoutMethod] = useState(true);
  const [savedDestinationLast4, setSavedDestinationLast4] = useState<string | null>(null);
  const [destinationVerified, setDestinationVerified] = useState(false);
  const [providerValidationStatus, setProviderValidationStatus] = useState<string | null>(null);
  const [maskedRecipientName, setMaskedRecipientName] = useState<string | null>(null);
  const [confirmationToken, setConfirmationToken] = useState<string | null>(null);
  const [checkingSafaricom, setCheckingSafaricom] = useState(false);
  const [confirmingSafaricomName, setConfirmingSafaricomName] = useState(false);

  useEffect(() => {
    let active = true;

    async function loadPayoutDestination() {
      setLoadingPayoutMethod(true);
      try {
        const { data, error } = await supabase.functions.invoke("get-creator-payout-destination", {
          method: "GET",
        });
        if (error) throw error;
        if (!data?.success) throw new Error(data?.error || "Could not load the saved payout method.");
        if (!active) return;

        const destination = data.destination;
        setSavedDestinationLast4(destination?.destination_last4 ?? null);
        setDestinationVerified(destination?.is_verified === true);
        setProviderValidationStatus(destination?.provider_validation_status ?? null);
        setMaskedRecipientName(destination?.provider_validation_name_masked ?? null);
      } catch (error) {
        if (!active) return;
        const message = error instanceof Error ? error.message : "Could not load the saved payout method.";
        toast.error(message);
      } finally {
        if (active) setLoadingPayoutMethod(false);
      }
    }

    void loadPayoutDestination();
    return () => {
      active = false;
    };
  }, []);

  function notifyAction(action: string) {
    toast.success(`${action} is ready to configure`);
  }

  async function saveMpesaDestination(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingPayoutMethod) return;

    const phone = mpesaPhone.trim();
    const normalizedPhone = normalizeKenyanMpesaNumber(phone);
    const normalizedConfirmation = normalizeKenyanMpesaNumber(confirmMpesaPhone);
    if (!isValidKenyanMpesaNumber(normalizedPhone)) {
      toast.error("Enter a valid Kenyan M-Pesa number.");
      return;
    }
    if (!normalizedConfirmation || normalizedPhone !== normalizedConfirmation) {
      toast.error("The M-Pesa numbers do not match. Check both entries.");
      return;
    }
    if (!confirmPayoutNumber) {
      toast.error("Please confirm that this is the correct M-Pesa number.");
      return;
    }

    setSavingPayoutMethod(true);
    try {
      const { data, error } = await supabase.functions.invoke("register-creator-payout-destination", {
        body: { phone, phoneConfirmation: confirmMpesaPhone, acceptedResponsibility: confirmPayoutNumber },
      });

      if (error) throw error;
      if (!data?.success || !data?.destination_last4) {
        throw new Error(data?.error || "Could not save the payout method.");
      }

      setSavedDestinationLast4(data.destination_last4);
      setDestinationVerified(false);
      setProviderValidationStatus(data.provider_validation_status ?? "not_supported");
      setMaskedRecipientName(null);
      setConfirmationToken(null);
      setMpesaPhone("");
      setConfirmMpesaPhone("");
      setConfirmPayoutNumber(false);
      setShowPayoutForm(false);
      toast.success("M-Pesa number saved securely. Provider validation is still unavailable.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not save the payout method.";
      toast.error(message);
    } finally {
      setSavingPayoutMethod(false);
    }
  }

  async function checkSavedDestinationWithSafaricom() {
    if (checkingSafaricom || !savedDestinationLast4 || destinationVerified) return;
    setCheckingSafaricom(true);
    setConfirmationToken(null);
    try {
      const { data, error } = await supabase.functions.invoke("check-creator-payout-hakikisha", { body: {} });
      if (error) throw error;
      if (!data?.success || !data?.confirmation_token || !data?.masked_recipient_name) {
        if (data?.provider_status) setProviderValidationStatus(data.provider_status);
        setMaskedRecipientName(null);
        throw new Error(data?.message || data?.error || "Safaricom could not verify this destination yet.");
      }
      setMaskedRecipientName(data.masked_recipient_name);
      setConfirmationToken(data.confirmation_token);
      setProviderValidationStatus("awaiting_user_confirmation");
      toast.success("Safaricom returned a masked registered name. Check it before confirming.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Safaricom verification is unavailable.";
      toast.error(message);
    } finally {
      setCheckingSafaricom(false);
    }
  }

  async function confirmSavedDestinationName() {
    if (!confirmationToken || confirmingSafaricomName) return;
    setConfirmingSafaricomName(true);
    try {
      const { data, error } = await supabase.functions.invoke("confirm-creator-payout-hakikisha", {
        body: { confirmation_token: confirmationToken, accepted: true },
      });
      if (error) throw error;
      if (!data?.success || data?.destination_verified !== true) {
        throw new Error(data?.error || "Could not confirm the M-Pesa destination.");
      }
      setDestinationVerified(true);
      setProviderValidationStatus("verified");
      setMaskedRecipientName(data.masked_recipient_name ?? maskedRecipientName);
      setConfirmationToken(null);
      toast.success("M-Pesa destination verified. No payout was sent.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not confirm the M-Pesa destination.";
      toast.error(message);
    } finally {
      setConfirmingSafaricomName(false);
    }
  }

  const payoutStatus = destinationVerified
    ? "Safaricom verified · registered name confirmed"
    : providerValidationStatus === "awaiting_user_confirmation"
      ? "Your number is saved · Safaricom returned a name · your confirmation is needed"
      : providerValidationStatus === "provider_rejected_or_unavailable"
        ? "Your number is saved · Safaricom could not verify it · withdrawals disabled"
        : providerValidationStatus === "response_received_no_name"
          ? "Your number is saved · Safaricom returned no registered name · withdrawals disabled"
          : providerValidationStatus === "not_supported"
            ? "Your number is saved · Safaricom verification has not been completed · withdrawals disabled"
            : savedDestinationLast4
              ? "Your number is saved and confirmed by you · Safaricom identity verification is still pending"
              : "Awaiting destination and provider verification";

  return (
    <section className="space-y-4 rounded-2xl border border-purple-500/30 bg-gradient-to-br from-purple-500/10 via-background to-indigo-500/10 p-4" aria-labelledby="creator-studio-title">
      <PlatformSafetyControls />
      <div className="flex items-start justify-between gap-3"><div><p id="creator-studio-title" className="flex items-center gap-2 font-display font-semibold"><Crown className="h-5 w-5 text-purple-300" /> Creator Studio</p><p className="text-xs text-muted-foreground">Analytics, publishing and monetization tools unlocked for Creator accounts.</p></div><span className="rounded-full bg-purple-500/20 px-2 py-1 text-[10px] font-semibold text-purple-200">CREATOR</span></div>
      <div className="grid gap-2 sm:grid-cols-2">{tools.map(([title, description, Icon], index) => { const tab = index === 2 ? "Audience" : index === 1 ? "Content" : "Home"; const destination = index === 3 ? "/create" : "/dashboard"; return <Link key={title} to={destination} search={destination === "/dashboard" ? { tab } : undefined} className="rounded-xl border bg-background/60 p-3 text-left transition-colors hover:border-purple-400/50 hover:bg-background"><Icon className="mb-2 h-4 w-4 text-purple-300" /><p className="text-sm font-semibold">{title}</p><p className="mt-1 text-xs text-muted-foreground">{description}</p><p className="mt-2 text-[10px] font-semibold text-purple-300">{index === 3 ? "Open publishing →" : "Open insights →"}</p></Link>; })}</div>
      <div className="grid grid-cols-2 gap-2"><Link to="/create" className="flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-3 py-3 text-xs font-semibold text-white shadow-lg shadow-violet-950/25">＋ Create content</Link><Link to="/create" className="flex items-center justify-center gap-2 rounded-xl border border-purple-400/20 bg-purple-500/10 px-3 py-3 text-xs font-semibold text-purple-100">Resume drafts <span className="rounded-full bg-purple-400/20 px-1.5 py-0.5 text-[10px]">{drafts.length}</span></Link></div>
      <div className="rounded-xl border border-white/10 bg-background/50 p-3"><p className="mb-2 text-xs font-semibold">Before you publish</p><div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px] text-muted-foreground"><span>✓ Strong opening hook</span><span>✓ Clear caption</span><span>✓ Relevant tags</span><span>✓ Preview crop & audio</span></div></div>
      <div className="grid gap-2 sm:grid-cols-2"><div className="rounded-xl border p-3"><p className="flex items-center gap-2 text-sm font-semibold"><CircleDollarSign className="h-4 w-4 text-emerald-400" /> Monetization suite</p><p className="mt-1 text-xs text-muted-foreground">Memberships from $2.99–$49.99, virtual gifts, micro-tips and paywalled posts/videos.</p><div className="mt-3 grid grid-cols-2 gap-2 text-xs"><span className="rounded-lg bg-muted p-2">15% Starter fee</span><span className="rounded-lg bg-emerald-500/10 p-2 text-emerald-300">55% ad split</span></div></div><div className="rounded-xl border p-3"><p className="flex items-center gap-2 text-sm font-semibold"><Wallet className="h-4 w-4 text-amber-300" /> Wallet payouts</p><p className="mt-1 text-xs text-muted-foreground">Withdrawals start at KES 1,000. Payouts are not sent until the destination and provider are verified.</p><button type="button" onClick={() => setShowPayoutForm((open) => !open)} aria-expanded={showPayoutForm} disabled={loadingPayoutMethod} className="mt-3 rounded-lg border px-2 py-1 text-xs disabled:opacity-50">{loadingPayoutMethod ? "Checking saved method..." : showPayoutForm ? "Close payout setup" : savedDestinationLast4 ? "View saved M-Pesa method" : "Set M-Pesa payout method"}</button>
        {showPayoutForm && savedDestinationLast4 && <div className="mt-3 rounded-lg border bg-background/60 p-3 text-xs"><p className="font-medium">Saved M-Pesa destination</p><p className="mt-1 text-muted-foreground">Ending •••• {savedDestinationLast4}</p><p className="mt-1 text-muted-foreground">{payoutStatus}</p><p className="mt-2 text-[10px] text-muted-foreground">Saving and confirming your number is separate from Safaricom identity verification. A saved number is not provider-verified until Hakikisha returns its registered name and you confirm the match.</p>{maskedRecipientName && <p className="mt-2 rounded-lg bg-muted/60 p-2 text-xs">Safaricom registered name: <strong>{maskedRecipientName}</strong></p>}<p className="mt-2 text-[11px] text-muted-foreground">Your full number remains encrypted and is not displayed here. Do not enter it again unless you intend to replace the saved destination.</p>{!destinationVerified && <button type="button" onClick={checkSavedDestinationWithSafaricom} disabled={checkingSafaricom || confirmingSafaricomName} className="mt-3 w-full rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">{checkingSafaricom ? "Checking with Safaricom..." : "Verify saved number with Safaricom"}</button>}{confirmationToken && maskedRecipientName && <div className="mt-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3"><p className="text-xs">Does this masked registered name belong to your M-Pesa account?</p><button type="button" onClick={confirmSavedDestinationName} disabled={confirmingSafaricomName} className="mt-2 w-full rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{confirmingSafaricomName ? "Confirming securely..." : "Yes, this is my M-Pesa name"}</button><p className="mt-1 text-[10px] text-muted-foreground">Confirmation expires after 10 minutes. No money is transferred.</p></div>}</div>}
        {showPayoutForm && !savedDestinationLast4 && <form onSubmit={saveMpesaDestination} className="mt-3 space-y-2">
          <label htmlFor="creator-mpesa-phone" className="block text-xs font-medium">Kenyan M-Pesa phone number</label>
          <input id="creator-mpesa-phone" type="tel" inputMode="tel" autoComplete="tel" value={mpesaPhone} onChange={(event) => setMpesaPhone(event.target.value)} placeholder="07XXXXXXXX" maxLength={20} required className="w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-purple-500" />
          <label htmlFor="creator-mpesa-phone-confirm" className="block text-xs font-medium">Confirm M-Pesa phone number</label>
          <input id="creator-mpesa-phone-confirm" type="tel" inputMode="tel" autoComplete="off" value={confirmMpesaPhone} onChange={(event) => setConfirmMpesaPhone(event.target.value)} onPaste={(event) => event.preventDefault()} placeholder="Re-enter 07XXXXXXXX" maxLength={20} required className="w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-purple-500" />
          <label className="flex items-start gap-2 text-[11px] text-muted-foreground"><input type="checkbox" checked={confirmPayoutNumber} onChange={(event) => setConfirmPayoutNumber(event.target.checked)} className="mt-0.5" /><span>I confirm this is the correct M-Pesa number. Payments sent to an incorrect number may not be recoverable.</span></label>
          <p className="text-[11px] text-muted-foreground">Your number is encrypted before it is stored. It is not displayed in full.</p>
          <button type="submit" disabled={savingPayoutMethod || !mpesaPhone.trim() || !confirmMpesaPhone.trim() || !confirmPayoutNumber} className="w-full rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50">{savingPayoutMethod ? "Saving securely..." : "Save M-Pesa number"}</button>
        </form>}
      </div></div>
      <div className="rounded-xl border p-3"><p className="mb-2 flex items-center gap-2 text-sm font-semibold"><Zap className="h-4 w-4 text-yellow-300" /> Ecosystem multiplier</p><div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4"><span className="rounded-lg bg-muted p-2">Starter<br /><b>15% fee</b></span><span className="rounded-lg bg-muted p-2">Catalyst<br /><b>12% fee</b></span><span className="rounded-lg bg-muted p-2">Pro<br /><b>8% fee</b></span><span className="rounded-lg bg-primary/15 p-2 text-primary">VIP<br /><b>5% fee</b></span></div><p className="mt-2 text-xs text-muted-foreground">Cross-format activity earns +10% to +50% feed priority and ad-pool eligibility.</p></div>
      <div className="space-y-2 rounded-xl border p-3"><p className="flex items-center gap-2 text-sm font-semibold"><MessageSquare className="h-4 w-4 text-sky-300" /> Audience management</p><label className="flex items-center justify-between gap-3 text-xs">DM Inbox: Primary, General, Requests<Switch checked={dmSorting} onCheckedChange={setDmSorting} /></label><label className="flex items-center justify-between gap-3 text-xs">Subscriber-only comments<Switch checked={subscriberComments} onCheckedChange={setSubscriberComments} /></label><label className="flex items-center justify-between gap-3 text-xs"><span className="flex items-center gap-1"><Pin className="h-3.5 w-3.5" /> Featured pinned row (up to 3)</span><Switch checked={pinnedRow} onCheckedChange={setPinnedRow} /></label></div>
      <div className="flex flex-wrap gap-2"><button type="button" onClick={() => notifyAction("Gift configuration")} className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs"><Gift className="h-3.5 w-3.5" /> Configure gifts</button><button type="button" onClick={() => notifyAction("Ad revenue eligibility")} className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs"><Radio className="h-3.5 w-3.5" /> Ad revenue eligibility</button><button type="button" onClick={() => notifyAction("Studio settings")} className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs"><Settings2 className="h-3.5 w-3.5" /> Studio settings</button></div>
    </section>
  );
}
