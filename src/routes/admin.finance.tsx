import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { dispatchPromotionWithdrawalSandbox, getPromotionWithdrawalAdminQueue, type PromotionWithdrawalAdminQueueItem } from "@/lib/promotion-payout-admin.functions";
import { Activity, ArrowDownLeft, ArrowUpRight, RefreshCw, ShieldCheck, Wallet } from "lucide-react";
import { toast } from "sonner";
import { PageHeader, Panel } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";

export const Route = createFileRoute("/admin/finance")({
  head: () => ({
    meta: [
      { title: "Admin Finance — NEXORA" },
      { name: "description", content: "Platform wallet activity and verified payment totals." },
    ],
  }),
  component: AdminFinancePage,
});

type CurrencySummary = {
  currency: string;
  completed_in: number | string;
  completed_out: number | string;
  pending_amount: number | string;
  pending_count: number;
};

type WalletTransaction = {
  id: string;
  user_id: string;
  display_name: string;
  handle: string | null;
  amount: number | string;
  currency: string;
  kind: "in" | "out";
  label: string;
  payment_channel: string;
  gateway_reference: string | null;
  status: string;
  created_at: string;
  verified_at: string | null;
};

type FinanceData = {
  summary: CurrencySummary[];
  transactions: WalletTransaction[];
};

const money = (amount: number | string, currency: string) =>
  new Intl.NumberFormat("en-KE", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(Number(amount) || 0);

function AdminFinancePage() {
  const { user, ready } = useSession();
  const [data, setData] = useState<FinanceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [denied, setDenied] = useState(false);
  const [withdrawals, setWithdrawals] = useState<PromotionWithdrawalAdminQueueItem[]>([]);
  const [withdrawalLoading, setWithdrawalLoading] = useState(false);
  const [dispatchingId, setDispatchingId] = useState<string | null>(null);

  const loadFinance = useCallback(async (silent = false) => {
    if (!user?.id) {
      setLoading(false);
      setData(null);
      return;
    }
    if (silent) setRefreshing(true);
    else setLoading(true);

    const { data: result, error } = await (supabase as any).rpc("admin_get_wallet_finance", {
      p_limit: 50,
      p_offset: 0,
    });

    if (error) {
      const isDenied = /administrator access required|permission denied|not authorized/i.test(error.message);
      setDenied(isDenied);
      if (!isDenied) toast.error("Could not load finance data.");
      setData(null);
    } else {
      setDenied(false);
      setData(result as unknown as FinanceData);
      setWithdrawalLoading(true);
      try {
        const queue = await getPromotionWithdrawalAdminQueue();
        setWithdrawals(queue.withdrawals);
      } catch {
        toast.error("Could not load promotion withdrawals.");
        setWithdrawals([]);
      } finally {
        setWithdrawalLoading(false);
      }
    }
    setLoading(false);
    setRefreshing(false);
  }, [user?.id]);

  useEffect(() => {
    if (ready) void loadFinance();
  }, [ready, loadFinance]);


  const dispatchSandboxWithdrawal = async (withdrawal: PromotionWithdrawalAdminQueueItem) => {
    const amount = money(Number(withdrawal.payoutAmountMinor) / 100, withdrawal.currency);
    const confirmed = window.confirm(
      `Send a Daraja SANDBOX test payout for ${amount} to the verified destination ending ${withdrawal.destinationLast4 || "****"}? This is not a live M-Pesa transfer.`,
    );
    if (!confirmed) return;

    setDispatchingId(withdrawal.id);
    try {
      const result = await dispatchPromotionWithdrawalSandbox({
        data: {
          withdrawalId: withdrawal.id,
          reason: "Administrator approved Daraja Sandbox payout test.",
          confirmSandboxOnly: true,
        },
      });
      if (result.success && "accepted" in result && result.accepted && "message" in result) {
        toast.success(result.message);
      } else {
        const feedback = "message" in result
          ? result.message
          : "error" in result ? result.error : "Sandbox dispatch was not completed.";
        toast.error(feedback);
      }
      await loadFinance(true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Sandbox dispatch failed.");
    } finally {
      setDispatchingId(null);
    }
  };

  if (!ready || loading) {
    return <div className="py-16 text-center text-sm text-muted-foreground">Loading finance overview…</div>;
  }

  if (!user) {
    return (
      <Panel className="space-y-2">
        <ShieldCheck className="h-6 w-6 text-muted-foreground" />
        <h1 className="text-xl font-semibold">Administrator sign-in required</h1>
        <p className="text-sm text-muted-foreground">Sign in with an authorized Nexora administrator account to view platform finance.</p>
      </Panel>
    );
  }

  if (denied || !data) {
    return (
      <Panel className="space-y-2">
        <ShieldCheck className="h-6 w-6 text-destructive" />
        <h1 className="text-xl font-semibold">Access restricted</h1>
        <p className="text-sm text-muted-foreground">This page is only available to authorized Nexora platform administrators.</p>
      </Panel>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Admin Finance"
        subtitle="Verified wallet activity across the Nexora platform"
        action={
          <Button variant="outline" size="sm" onClick={() => void loadFinance(true)} disabled={refreshing}>
            <RefreshCw className={`mr-2 h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {data.summary.map((item) => (
          <Panel key={item.currency} className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-muted-foreground">{item.currency} wallet flow</p>
              <Wallet className="h-4 w-4 text-accent" />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Verified top-ups</p>
              <p className="text-2xl font-bold tabular-nums">{money(item.completed_in, item.currency)}</p>
            </div>
            <div className="grid grid-cols-2 gap-3 border-t pt-3">
              <div>
                <p className="text-xs text-muted-foreground">Completed outflows</p>
                <p className="font-semibold tabular-nums">{money(item.completed_out, item.currency)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Pending</p>
                <p className="font-semibold tabular-nums">{money(item.pending_amount, item.currency)}</p>
                <p className="text-xs text-muted-foreground">{item.pending_count} transactions</p>
              </div>
            </div>
          </Panel>
        ))}
        {data.summary.length === 0 && (
          <Panel className="sm:col-span-2 xl:col-span-3">
            <p className="text-sm text-muted-foreground">No wallet activity has been recorded yet.</p>
          </Panel>
        )}
      </div>

      <Panel className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold">Promotion withdrawals</h2>
            <p className="text-xs text-muted-foreground">Administrator queue · Daraja integration is Sandbox-only</p>
          </div>
          <Button variant="outline" size="sm" onClick={() => void loadFinance(true)} disabled={refreshing || withdrawalLoading}>
            <RefreshCw className={`mr-2 h-4 w-4 ${refreshing || withdrawalLoading ? "animate-spin" : ""}`} />
            Refresh queue
          </Button>
        </div>
        <div className="rounded-xl border border-warning/30 bg-warning/5 p-3 text-sm">
          <p className="font-semibold">Sandbox testing only</p>
          <p className="mt-1 text-xs text-muted-foreground">No live payouts are enabled. A Daraja acceptance keeps the withdrawal in Processing until the signed callback confirms its final result. Requests on hold or requiring identity checks cannot be dispatched here.</p>
        </div>
        {withdrawalLoading ? (
          <p className="py-5 text-center text-sm text-muted-foreground">Loading promotion withdrawals…</p>
        ) : withdrawals.length === 0 ? (
          <p className="py-5 text-center text-sm text-muted-foreground">No open promotion withdrawals.</p>
        ) : (
          <div className="divide-y">
            {withdrawals.map((withdrawal) => {
              const canDispatch = withdrawal.method === "mpesa" &&
                (withdrawal.status === "pending" || withdrawal.status === "queued") &&
                !withdrawal.identityCheckRequired;
              return (
                <div key={withdrawal.id} className="flex flex-wrap items-center gap-3 py-4">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">{money(Number(withdrawal.payoutAmountMinor) / 100, withdrawal.currency)}</p>
                    <p className="text-xs text-muted-foreground">{withdrawal.destinationLabel}{withdrawal.destinationLast4 ? ` · ending ${withdrawal.destinationLast4}` : ""}</p>
                    <p className="text-xs text-muted-foreground">Requested {new Date(withdrawal.requestedAt).toLocaleString()}</p>
                    {withdrawal.holdReason && <p className="mt-1 text-xs text-warning">{withdrawal.holdReason}</p>}
                    {withdrawal.identityCheckRequired && <p className="mt-1 text-xs text-warning">Identity verification required</p>}
                    <p className="mt-1 font-mono text-[10px] text-muted-foreground">{withdrawal.id}</p>
                  </div>
                  <div className="flex flex-col items-end gap-2">
                    <span className={`rounded-full px-2 py-1 text-[10px] font-semibold capitalize ${withdrawal.status === "processing" ? "bg-accent/10 text-accent" : withdrawal.status === "held_for_review" ? "bg-warning/10 text-warning" : "bg-muted text-muted-foreground"}`}>
                      {withdrawal.status.replaceAll("_", " ")}
                    </span>
                    {canDispatch && (
                      <Button size="sm" disabled={dispatchingId !== null} onClick={() => void dispatchSandboxWithdrawal(withdrawal)}>
                        {dispatchingId === withdrawal.id ? "Sending test…" : "Send Sandbox test"}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Panel>

      <Panel className="space-y-4">
        <div className="flex items-center gap-2">
          <Activity className="h-5 w-5 text-accent" />
          <div>
            <h2 className="font-semibold">Recent wallet transactions</h2>
            <p className="text-xs text-muted-foreground">Latest 50 transactions, newest first</p>
          </div>
        </div>

        {data.transactions.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">No wallet transactions found.</p>
        ) : (
          <div className="divide-y">
            {data.transactions.map((tx) => (
              <div key={tx.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-muted">
                  {tx.kind === "in" ? <ArrowDownLeft className="h-5 w-5 text-success" /> : <ArrowUpRight className="h-5 w-5 text-muted-foreground" />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{tx.display_name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {tx.label} · {tx.payment_channel}{tx.handle ? ` · @${tx.handle}` : ""}
                  </p>
                  <p className="text-xs text-muted-foreground">{new Date(tx.created_at).toLocaleString()}</p>
                  {tx.gateway_reference && (
                    <p className="truncate font-mono text-[10px] text-muted-foreground">Ref: {tx.gateway_reference}</p>
                  )}
                </div>
                <div className="text-right">
                  <p className="font-semibold tabular-nums">{tx.kind === "in" ? "+" : "−"}{money(tx.amount, tx.currency)}</p>
                  <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ${tx.status === "completed" ? "bg-success/10 text-success" : tx.status === "pending" ? "bg-warning/10 text-warning" : "bg-muted text-muted-foreground"}`}>
                    {tx.status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>
      <p className="text-xs text-muted-foreground">Wallet finance remains read-only. The promotion withdrawal controls above are restricted to authorized administrators and Daraja Sandbox.</p>
    </div>
  );
}
