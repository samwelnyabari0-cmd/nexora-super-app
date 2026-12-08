import { useEffect, useState, type FormEvent } from "react";
import { ShieldCheck, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { isValidKenyanMpesaNumber, normalizeKenyanMpesaNumber } from "@/lib/kenyan-mpesa";

export function CreatorPayoutDestinationSettings() {
  const [showForm, setShowForm] = useState(false);
  const [phone, setPhone] = useState("");
  const [confirmPhone, setConfirmPhone] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [last4, setLast4] = useState<string | null>(null);
  const [verified, setVerified] = useState(false);
  const [providerStatus, setProviderStatus] = useState<string | null>(null);
  const [maskedName, setMaskedName] = useState<string | null>(null);
  const [confirmationToken, setConfirmationToken] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const { data, error } = await supabase.functions.invoke("get-creator-payout-destination", { method: "GET" });
        if (error) throw error;
        if (!data?.success) throw new Error(data?.error || "Could not load the saved payout method.");
        if (!active) return;
        const destination = data.destination;
        setLast4(destination?.destination_last4 ?? null);
        setVerified(destination?.is_verified === true);
        setProviderStatus(destination?.provider_validation_status ?? null);
        setMaskedName(destination?.provider_validation_name_masked ?? null);
      } catch (error) {
        if (active) toast.error(error instanceof Error ? error.message : "Could not load the saved payout method.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, []);

  async function saveDestination(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const normalized = normalizeKenyanMpesaNumber(phone.trim());
    const confirmation = normalizeKenyanMpesaNumber(confirmPhone.trim());
    if (!isValidKenyanMpesaNumber(normalized)) return void toast.error("Enter a valid Kenyan M-Pesa number.");
    if (!confirmation || normalized !== confirmation) return void toast.error("The M-Pesa numbers do not match.");
    if (!accepted) return void toast.error("Confirm that this is the correct M-Pesa number.");
    setSaving(true);
    try {
      const { data, error } = await supabase.functions.invoke("register-creator-payout-destination", {
        body: { phone, phoneConfirmation: confirmPhone, acceptedResponsibility: accepted },
      });
      if (error) throw error;
      if (!data?.success || !data?.destination_last4) throw new Error(data?.error || "Could not save the payout method.");
      setLast4(data.destination_last4);
      setVerified(false);
      setProviderStatus(data.provider_validation_status ?? "not_supported");
      setMaskedName(null);
      setConfirmationToken(null);
      setPhone("");
      setConfirmPhone("");
      setAccepted(false);
      setShowForm(false);
      toast.success("M-Pesa number saved securely. Safaricom verification is still required.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save the payout method.");
    } finally { setSaving(false); }
  }

  async function checkWithSafaricom() {
    if (checking || !last4 || verified) return;
    setChecking(true);
    setConfirmationToken(null);
    try {
      const { data, error } = await supabase.functions.invoke("check-creator-payout-hakikisha", { body: {} });
      if (error) throw error;
      if (!data?.success || !data?.confirmation_token || !data?.masked_recipient_name) {
        if (data?.provider_status) setProviderStatus(data.provider_status);
        setMaskedName(null);
        throw new Error(data?.message || data?.error || "Safaricom could not verify this destination yet.");
      }
      setMaskedName(data.masked_recipient_name);
      setConfirmationToken(data.confirmation_token);
      setProviderStatus("awaiting_user_confirmation");
      toast.success("Check the masked registered name before confirming.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Safaricom verification is unavailable.");
    } finally { setChecking(false); }
  }

  async function confirmRegisteredName() {
    if (!confirmationToken || confirming) return;
    setConfirming(true);
    try {
      const { data, error } = await supabase.functions.invoke("confirm-creator-payout-hakikisha", {
        body: { confirmation_token: confirmationToken, accepted: true },
      });
      if (error) throw error;
      if (!data?.success || data?.destination_verified !== true) throw new Error(data?.error || "Could not confirm the M-Pesa destination.");
      setVerified(true);
      setProviderStatus("verified");
      setMaskedName(data.masked_recipient_name ?? maskedName);
      setConfirmationToken(null);
      toast.success("M-Pesa destination verified. No payout was sent.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not confirm the M-Pesa destination.");
    } finally { setConfirming(false); }
  }

  const status = verified
    ? "Safaricom verified · registered name confirmed"
    : providerStatus === "awaiting_user_confirmation"
      ? "Safaricom returned a registered name · your confirmation is needed"
      : providerStatus === "provider_rejected_or_unavailable"
        ? "Safaricom could not verify it · withdrawals disabled"
        : providerStatus === "response_received_no_name"
          ? "Safaricom returned no registered name · withdrawals disabled"
          : providerStatus === "not_supported"
            ? "Safaricom verification has not been completed · withdrawals disabled"
            : last4 ? "Number saved · provider verification pending" : "No payout method saved";

  return (
    <section className="space-y-3 rounded-xl border p-4">
      <div className="flex items-start gap-3">
        <span className="rounded-xl bg-emerald-500/15 p-2 text-emerald-400"><Smartphone className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1"><p className="font-semibold">Saved M-Pesa payout method</p><p className="mt-1 text-xs text-muted-foreground">Withdrawals start at KES 1,000. Saving a number does not verify it or send money.</p></div>
        <span className={verified ? "rounded-full bg-emerald-500/15 px-2 py-1 text-[10px] text-emerald-300" : "rounded-full bg-amber-500/15 px-2 py-1 text-[10px] text-amber-300"}>{verified ? "Verified" : "Pending"}</span>
      </div>
      {loading ? <p className="text-xs text-muted-foreground">Checking saved method…</p> : last4 ? (
        <div className="rounded-lg border bg-muted/40 p-3 text-xs">
          <p className="font-medium">M-Pesa ·•••• {last4}</p><p className="mt-1 text-muted-foreground">{status}</p>
          {maskedName && <p className="mt-2 rounded-lg bg-muted p-2">Safaricom registered name: <strong>{maskedName}</strong></p>}
          {!verified && <button type="button" onClick={checkWithSafaricom} disabled={checking || confirming} className="mt-3 w-full rounded-lg bg-primary px-3 py-2 font-semibold text-primary-foreground disabled:opacity-50">{checking ? "Checking with Safaricom…" : "Verify saved number with Safaricom"}</button>}
          {confirmationToken && maskedName && <div className="mt-3 rounded-lg border border-emerald-500/30 p-3"><p>Does this masked registered name belong to your M-Pesa account?</p><button type="button" onClick={confirmRegisteredName} disabled={confirming} className="mt-2 w-full rounded-lg bg-emerald-600 px-3 py-2 font-semibold text-white disabled:opacity-50">{confirming ? "Confirming…" : "Yes, this is my M-Pesa name"}</button><p className="mt-1 text-[10px] text-muted-foreground">Confirmation expires after 10 minutes. No money is transferred.</p></div>}
        </div>
      ) : <p className="text-xs text-muted-foreground">No default payout destination saved yet.</p>}
      <button type="button" onClick={() => setShowForm(open => !open)} disabled={loading || saving} className="rounded-lg border px-3 py-2 text-xs font-semibold disabled:opacity-50">{showForm ? "Close setup" : last4 ? "Replace M-Pesa number" : "Add M-Pesa number"}</button>
      {showForm && <form onSubmit={saveDestination} className="space-y-2 rounded-lg border bg-muted/20 p-3">
        <label className="block space-y-1 text-xs font-medium">Kenyan M-Pesa phone number<input type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="07XXXXXXXX" maxLength={20} required className="w-full rounded-lg border bg-background px-3 py-2 text-sm" /></label>
        <label className="block space-y-1 text-xs font-medium">Confirm M-Pesa phone number<input type="tel" inputMode="tel" autoComplete="off" value={confirmPhone} onChange={e => setConfirmPhone(e.target.value)} onPaste={e => e.preventDefault()} placeholder="Re-enter 07XXXXXXXX" maxLength={20} required className="w-full rounded-lg border bg-background px-3 py-2 text-sm" /></label>
        <label className="flex items-start gap-2 text-[11px] text-muted-foreground"><input type="checkbox" checked={accepted} onChange={e => setAccepted(e.target.checked)} className="mt-0.5" /><span>I confirm this is the correct M-Pesa number. Payments sent to an incorrect number may not be recoverable.</span></label>
        <p className="text-[11px] text-muted-foreground">Your full number is encrypted before storage and is never displayed here.</p>
        <button type="submit" disabled={saving || !phone.trim() || !confirmPhone.trim() || !accepted} className="w-full rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">{saving ? "Saving securely…" : "Save M-Pesa number"}</button>
      </form>}
      <a href="/profile/verification" className="inline-flex items-center gap-2 text-xs font-semibold text-primary"><ShieldCheck className="h-4 w-4" /> Complete identity verification</a>
    </section>
  );
}
