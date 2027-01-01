import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useState } from "react";
import { Activity, ArrowDownLeft, ArrowUpRight, RefreshCw, ShieldCheck, Wallet } from "lucide-react";
import { toast } from "sonner";
import { PageHeader, Panel } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";
import {
  listCreatorMonetizationApplicationsForAdmin,
  reviewCreatorMonetizationApplicationForAdmin,
} from "@/lib/paystack.functions";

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

type CreatorEconomicsRow = {
  id: string;
  gross_amount_kes: number;
  platform_fee_percent: number;
  platform_fee_kes: number;
  paystack_fee_kes: number | null;
  paystack_fee_status: "pending" | "recorded";
  payment_channel: string | null;
  creator_amount_kes: number;
  nexora_net_profit_kes: number | null;
  created_at: string;
};

type MerchantEconomicsRow = {
  id: string;
  order_reference: string;
  total_amount: number;
  platform_fee_percent: number | null;
  nexora_commission: number;
  paystack_fee_kes: number | null;
  paystack_fee_status: "pending" | "recorded";
  payment_channel: string | null;
  merchant_earnings: number;
  nexora_net_profit_kes: number | null;
  payment_status: string;
  created_at: string;
};

type CreatorMonetizationApplication = {
  application_id: string;
  creator_id: string;
  display_name: string;
  handle: string | null;
  avatar_url: string | null;
  application_status: "pending" | "approved" | "rejected" | "suspended";
  submitted_at: string;
  review_note: string | null;
  age_confirmed_18_plus: boolean;
  kyc_status: string;
  kyc_document_type: string | null;
};

type PaymentEconomics = {
  summary: Record<string, number>;
  creator_transactions: CreatorEconomicsRow[];
  merchant_transactions: MerchantEconomicsRow[];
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
  const [economics, setEconomics] = useState<PaymentEconomics | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [denied, setDenied] = useState(false);
  const [creatorApplications, setCreatorApplications] = useState<CreatorMonetizationApplication[]>([]);
  const [creatorApplicationError, setCreatorApplicationError] = useState("");
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [ageConfirmations, setAgeConfirmations] = useState<Record<string, boolean>>({});
  const [reviewingApplicationId, setReviewingApplicationId] = useState<string | null>(null);
  const listApplications = useServerFn(listCreatorMonetizationApplicationsForAdmin);
  const reviewApplication = useServerFn(reviewCreatorMonetizationApplicationForAdmin);

  const loadFinance = useCallback(async (silent = false) => {
    if (!user?.id) {
      setLoading(false);
      setData(null);
      setCreatorApplications([]);
      return;
    }
    if (silent) setRefreshing(true);
    else setLoading(true);

    const [walletResult, economicsResult, applicationsResult] = await Promise.all([
      (supabase as any).rpc("admin_get_wallet_finance", { p_limit: 50, p_offset: 0 }),
      (supabase as any).rpc("admin_get_payment_economics", { p_limit: 50 }),
      listApplications({ data: {} }),
    ]);

    if (walletResult.error) {
      const isDenied = /administrator access required|permission denied|not authorized/i.test(walletResult.error.message);
      setDenied(isDenied);
      if (!isDenied) toast.error("Could not load finance data.");
      setData(null);
      setEconomics(null);
      setCreatorApplications([]);
    } else {
      setDenied(false);
      setData(walletResult.data as unknown as FinanceData);
      setEconomics(economicsResult.error ? null : economicsResult.data as unknown as PaymentEconomics);
      if (economicsResult.error) {
        console.error("[Admin Finance] Payment economics unavailable", economicsResult.error);
      }
      if (applicationsResult.success) {
        setCreatorApplications(applicationsResult.applications as CreatorMonetizationApplication[]);
        setCreatorApplicationError("");
      } else {
        setCreatorApplications([]);
        setCreatorApplicationError(applicationsResult.error);
      }
    }
    setLoading(false);
    setRefreshing(false);
  }, [listApplications, user?.id]);

  useEffect(() => {
    if (ready) void loadFinance();
  }, [ready, loadFinance]);

  async function reviewCreatorApplication(
    application: CreatorMonetizationApplication,
    decision: "approved" | "rejected" | "suspended",
  ) {
    const ageConfirmed = ageConfirmations[application.application_id] ?? application.age_confirmed_18_plus;
    if (decision === "approved" && (!ageConfirmed || application.kyc_status !== "verified")) {
      toast.error("Verified KYC and an explicit 18+ confirmation are required before approval.");
      return;
    }

    setReviewingApplicationId(application.application_id);
    try {
      const result = await reviewApplication({
        data: {
          applicationId: application.application_id,
          decision,
          reviewNote: reviewNotes[application.application_id] ?? application.review_note ?? "",
          confirmAge18Plus: decision === "approved" && ageConfirmed,
        },
      });
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      toast.success(decision === "approved" ? "Creator monetization approved." : decision === "rejected" ? "Creator application rejected." : "Creator monetization suspended.");
      await loadFinance(true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not review this application.");
    } finally {
      setReviewingApplicationId(null);
    }
  }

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

      {economics && (
        <>
          <section className="space-y-3">
            <div>
              <h2 className="text-lg font-semibold">Payment economics</h2>
              <p className="text-xs text-muted-foreground">
                Actual Nexora fees less recorded Paystack collection costs. Pending fees are not treated as zero profit.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {[
                ["Creator commission revenue", economics.summary.creator_platform_revenue_kes],
                ["Creator Paystack costs", economics.summary.creator_paystack_fees_recorded_kes],
                ["Creator net before payout costs", economics.summary.creator_profit_before_payout_costs_kes],
                ["Merchant fee revenue", economics.summary.merchant_platform_revenue_kes],
                ["Merchant Paystack costs", economics.summary.merchant_paystack_fees_recorded_kes],
                ["Merchant net before refunds / payout costs", economics.summary.merchant_profit_before_refunds_and_payout_costs_kes],
              ].map(([label, value]) => (
                <Panel key={String(label)} className="space-y-1">
                  <p className="text-xs text-muted-foreground">{label}</p>
                  <p className="text-xl font-bold tabular-nums">{money(Number(value ?? 0), "KES")}</p>
                </Panel>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              Fee reconciliation pending: {economics.summary.creator_fee_pending_count ?? 0} creator transactions · {economics.summary.merchant_fee_pending_count ?? 0} merchant orders.
              Net figures exclude creator withdrawal charges, refunds, chargebacks, taxes and operating expenses.
            </p>
          </section>

          <Panel className="space-y-3">
            <div>
              <h3 className="font-semibold">Creator transaction breakdown</h3>
              <p className="text-xs text-muted-foreground">Gross payment · Nexora commission · Paystack fee · creator payout · Nexora net</p>
            </div>
            {economics.creator_transactions.length === 0 ? (
              <p className="text-sm text-muted-foreground">No creator monetization payments recorded.</p>
            ) : (
              <div className="space-y-2">
                {economics.creator_transactions.map((tx) => (
                  <div key={tx.id} className="grid grid-cols-2 gap-2 rounded-xl border p-3 text-xs sm:grid-cols-5">
                    <div><p className="text-muted-foreground">Gross</p><p className="font-semibold">{money(tx.gross_amount_kes, "KES")}</p></div>
                    <div><p className="text-muted-foreground">Nexora ({tx.platform_fee_percent}%)</p><p className="font-semibold">{money(tx.platform_fee_kes, "KES")}</p></div>
                    <div><p className="text-muted-foreground">Paystack</p><p className="font-semibold">{tx.paystack_fee_status === "recorded" ? money(tx.paystack_fee_kes ?? 0, "KES") : "Pending"}</p></div>
                    <div><p className="text-muted-foreground">Creator payout</p><p className="font-semibold">{money(tx.creator_amount_kes, "KES")}</p></div>
                    <div><p className="text-muted-foreground">Nexora net</p><p className="font-semibold">{tx.nexora_net_profit_kes === null ? "Pending" : money(tx.nexora_net_profit_kes, "KES")}</p></div>
                    <p className="col-span-2 text-muted-foreground sm:col-span-5">{tx.payment_channel ?? "Channel pending"} · {new Date(tx.created_at).toLocaleString()}</p>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel className="space-y-3">
            <div>
              <h3 className="font-semibold">Merchant storefront breakdown</h3>
              <p className="text-xs text-muted-foreground">Gross order · Nexora merchant fee · Paystack fee · merchant payout · Nexora net</p>
            </div>
            {economics.merchant_transactions.length === 0 ? (
              <p className="text-sm text-muted-foreground">No paid merchant orders recorded.</p>
            ) : (
              <div className="space-y-2">
                {economics.merchant_transactions.map((tx) => (
                  <div key={tx.id} className="grid grid-cols-2 gap-2 rounded-xl border p-3 text-xs sm:grid-cols-5">
                    <div><p className="text-muted-foreground">Gross</p><p className="font-semibold">{money(tx.total_amount, "KES")}</p></div>
                    <div><p className="text-muted-foreground">Nexora ({tx.platform_fee_percent ?? 0}%)</p><p className="font-semibold">{money(tx.nexora_commission, "KES")}</p></div>
                    <div><p className="text-muted-foreground">Paystack</p><p className="font-semibold">{tx.paystack_fee_status === "recorded" ? money(tx.paystack_fee_kes ?? 0, "KES") : "Pending"}</p></div>
                    <div><p className="text-muted-foreground">Merchant payout</p><p className="font-semibold">{money(tx.merchant_earnings, "KES")}</p></div>
                    <div><p className="text-muted-foreground">Nexora net</p><p className="font-semibold">{tx.nexora_net_profit_kes === null ? "Pending" : money(tx.nexora_net_profit_kes, "KES")}</p></div>
                    <p className="col-span-2 text-muted-foreground sm:col-span-5">{tx.order_reference} · {tx.payment_channel ?? "Channel pending"} · {new Date(tx.created_at).toLocaleString()}</p>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </>
      )}


      <Panel className="space-y-4">
        <div>
          <h2 className="font-semibold">Creator monetization applications</h2>
          <p className="text-xs text-muted-foreground">Review creator eligibility before enabling fan memberships. Approval requires verified KYC and an explicit 18+ confirmation.</p>
        </div>
        {creatorApplicationError && <p className="rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-xs text-muted-foreground">Could not load applications: {creatorApplicationError}</p>}
        {!creatorApplicationError && creatorApplications.length === 0 && <p className="text-sm text-muted-foreground">No creator monetization applications are waiting or recorded.</p>}
        <div className="space-y-3">
          {creatorApplications.map((application) => {
            const ageConfirmed = ageConfirmations[application.application_id] ?? application.age_confirmed_18_plus;
            const isReviewing = reviewingApplicationId === application.application_id;
            return (
              <div key={application.application_id} className="space-y-3 rounded-xl border p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold">{application.display_name || "NEXORA creator"}</p>
                    <p className="text-xs text-muted-foreground">{application.handle ? "@" + application.handle : application.creator_id} · Submitted {new Date(application.submitted_at).toLocaleDateString()}</p>
                  </div>
                  <span className="rounded-full border px-2 py-1 text-[10px] font-semibold uppercase">{application.application_status}</span>
                </div>
                <div className="flex flex-wrap gap-2 text-xs">
                  <span className="rounded-lg bg-muted px-2 py-1">KYC: {application.kyc_status}</span>
                  <span className="rounded-lg bg-muted px-2 py-1">Age confirmed: {application.age_confirmed_18_plus ? "Yes" : "No"}</span>
                </div>
                {application.review_note && <p className="text-xs text-muted-foreground">Previous review: {application.review_note}</p>}
                {application.application_status !== "rejected" && (
                  <label className="grid gap-1 text-xs text-muted-foreground">
                    Review note
                    <textarea
                      rows={2}
                      maxLength={500}
                      value={reviewNotes[application.application_id] ?? application.review_note ?? ""}
                      onChange={(event) => setReviewNotes((current) => ({ ...current, [application.application_id]: event.target.value }))}
                      className="w-full rounded-lg border bg-background px-3 py-2 text-sm text-foreground"
                      placeholder="Record the reason for this decision."
                    />
                  </label>
                )}
                {(application.application_status === "pending" || application.application_status === "suspended") && (
                  <div className="space-y-2">
                    <label className="flex items-start gap-2 text-xs text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={ageConfirmed}
                        onChange={(event) => setAgeConfirmations((current) => ({ ...current, [application.application_id]: event.target.checked }))}
                        className="mt-0.5 h-4 w-4 accent-primary"
                      />
                      I have verified that this creator is 18 or older using the approved KYC evidence.
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" disabled={isReviewing || !ageConfirmed || application.kyc_status !== "verified"} onClick={() => void reviewCreatorApplication(application, "approved")}>
                        {isReviewing ? "Reviewing…" : application.application_status === "suspended" ? "Re-approve" : "Approve"}
                      </Button>
                      {application.application_status === "pending" && <Button size="sm" variant="outline" disabled={isReviewing} onClick={() => void reviewCreatorApplication(application, "rejected")}>Reject</Button>}
                    </div>
                    {application.kyc_status !== "verified" && <p className="text-xs text-amber-600">Approval is blocked until KYC is verified.</p>}
                  </div>
                )}
                {application.application_status === "approved" && (
                  <Button size="sm" variant="outline" disabled={isReviewing} onClick={() => void reviewCreatorApplication(application, "suspended")}>Suspend monetization</Button>
                )}
                {application.application_status === "rejected" && <p className="text-xs text-muted-foreground">The creator can submit a new application from Creator Studio.</p>}
              </div>
            );
          })}
        </div>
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
      <p className="text-xs text-muted-foreground">This view is read-only. Payment verification and wallet ledger changes remain server-controlled.</p>
    </div>
  );
}
