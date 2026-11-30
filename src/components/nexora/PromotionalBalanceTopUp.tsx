import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, Megaphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/nexora/ui";
import {
  initPromotionalBalanceTopUp,
  verifyPromotionalBalanceTopUp,
} from "@/lib/paystack.functions";
import { useSession } from "@/lib/session";
import { supabase } from "@/integrations/supabase/client";

const REF_KEY = "nexora.paystack.promotion-wallet-ref";

export function PromotionalBalanceTopUp() {
  const { user } = useSession();
  const init = useServerFn(initPromotionalBalanceTopUp);
  const verify = useServerFn(verifyPromotionalBalanceTopUp);
  const [amount, setAmount] = useState("200");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [balanceMinor, setBalanceMinor] = useState<number | null>(null);

  useEffect(() => {
    if (!user) { setBalanceMinor(null); return; }
    let active = true;
    const loadBalance = async () => {
      const { data, error } = await (supabase as any).rpc("get_my_promotion_wallet");
      if (!active) return;
      if (error) {
        console.error("Could not load Promotional Balance:", error.message);
        return;
      }
      const row = Array.isArray(data) ? data[0] : data;
      setBalanceMinor(row ? Number(row.promotional_balance_minor ?? 0) : 0);
    };
    void loadBalance();
    const refreshBalance = () => void loadBalance();
    window.addEventListener("nexora:wallet-refresh", refreshBalance);
    return () => {
      active = false;
      window.removeEventListener("nexora:wallet-refresh", refreshBalance);
    };
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("promo_topup") !== "return") return;
    const reference = url.searchParams.get("reference")
      ?? url.searchParams.get("trxref")
      ?? localStorage.getItem(REF_KEY);
    if (!reference) {
      setMessage("Payment reference not found. If you completed payment, contact support with your Paystack receipt.");
      window.history.replaceState({}, "", "/wallet");
      return;
    }

    let active = true;
    setBusy(true);
    verify({ data: { reference } })
      .then((result) => {
        if (!active) return;
        if (result.paid) {
          toast.success(`Promotional Balance funded: KES ${result.amount.toLocaleString("en-KE", { minimumFractionDigits: 2 })}`);
          setMessage(result.recorded
            ? "Payment verified and credited to Promotional Balance."
            : "This payment was already credited. No duplicate credit was made.");
          window.dispatchEvent(new Event("nexora:wallet-refresh"));
        } else {
          setMessage(result.error ?? "Payment could not be verified. You can retry verification using your Paystack reference.");
        }
      })
      .catch(() => {
        if (active) setMessage("Could not verify payment. Please retry or contact support with your Paystack reference.");
      })
      .finally(() => {
        if (!active) return;
        setBusy(false);
        localStorage.removeItem(REF_KEY);
        window.history.replaceState({}, "", "/wallet");
      });
    return () => { active = false; };
  }, [user, verify]);

  const start = async () => {
    const value = Number(amount);
    if (!Number.isFinite(value) || value < 10 || Math.round(value * 100) !== value * 100) {
      setMessage("Enter a valid amount of at least KES 10, using up to two decimal places.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const result = await init({ data: { amount: value } });
      if ("error" in result && result.error) {
        setMessage(result.error);
        return;
      }
      if ("authorizationUrl" in result && result.authorizationUrl && result.reference) {
        localStorage.setItem(REF_KEY, result.reference);
        window.location.assign(result.authorizationUrl);
      } else {
        setMessage("Paystack did not return a checkout link. Please try again.");
      }
    } catch {
      setMessage("Could not start the top-up. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel className="space-y-3 border-emerald-400/25">
      <div className="flex items-center gap-2">
        <span className="rounded-xl bg-emerald-500/15 p-2 text-emerald-400"><Megaphone className="h-4 w-4" /></span>
        <div>
          <p className="font-semibold">Fund Promotional Balance</p>
          <p className="text-xs text-muted-foreground">For Regular Promotions and Sponsored Pins only</p>
        </div>
      </div>
      <div className="rounded-xl bg-emerald-500/10 px-3 py-2">
        <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Promotional Balance</p>
        <p className="text-xl font-bold text-emerald-400">
          {balanceMinor === null ? "Loading…" : `KSh ${(balanceMinor / 100).toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
        </p>
      </div>
      <p className="text-xs text-muted-foreground">
        This is separate from your creator wallet. Promotional Balance is non-withdrawable and can only fund Nexora promotions. Credits are added after Paystack confirms the exact payment.
      </p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          aria-label="Promotional Balance top-up amount in KES"
          inputMode="decimal"
          value={amount}
          onChange={(event) => setAmount(event.target.value.replace(/[^\d.]/g, ""))}
          className="w-full min-w-0 flex-1 rounded-xl border bg-background px-3 py-2.5"
        />
        <Button onClick={start} disabled={busy} className="bg-emerald-600 text-white hover:bg-emerald-700">
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Fund KES {amount || "0"}
        </Button>
      </div>
      {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
    </Panel>
  );
}
