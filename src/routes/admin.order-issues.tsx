import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { AlertCircle, RefreshCw, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { PageHeader, Panel } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";

export const Route = createFileRoute("/admin/order-issues")({
  head: () => ({ meta: [{ title: "Order issue review — NEXORA" }] }),
  component: AdminOrderIssuesPage,
});

type Issue = {
  id: string;
  order_id: string;
  order_reference: string;
  buyer_name: string;
  buyer_handle: string | null;
  merchant_name: string;
  merchant_handle: string | null;
  request_type: string;
  description: string;
  status: string;
  merchant_response: string | null;
  admin_decision: string | null;
  admin_note: string | null;
  total_amount: number | string;
  payment_status: string;
  fulfillment_status: string;
  created_at: string;
};

const decisions = [
  ["refund_approved_pending_manual", "Approve refund — manual processing pending"],
  ["refund_declined", "Decline refund request"],
  ["resolved_no_refund", "Resolve without refund"],
  ["needs_more_info", "Request more information"],
] as const;

const money = (value: number | string) =>
  new Intl.NumberFormat("en-KE", { style: "currency", currency: "KES", maximumFractionDigits: 2 }).format(Number(value) || 0);

function AdminOrderIssuesPage() {
  const { user, ready } = useSession();
  const [issues, setIssues] = useState<Issue[]>([]);
  const [status, setStatus] = useState("all");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [decisionById, setDecisionById] = useState<Record<string, string>>({});
  const [noteById, setNoteById] = useState<Record<string, string>>({});
  const [denied, setDenied] = useState(false);

  const load = useCallback(async () => {
    if (!user?.id) { setLoading(false); return; }
    setLoading(true);
    const { data, error } = await (supabase as any).rpc("admin_get_store_order_issues", {
      p_status: status,
      p_limit: 100,
    });
    setLoading(false);
    if (error) {
      setDenied(/administrator access required|permission denied|not authorized/i.test(error.message));
      if (!/administrator access required|permission denied|not authorized/i.test(error.message)) {
        toast.error("Could not load marketplace order issues.");
      }
      setIssues([]);
      return;
    }
    setDenied(false);
    setIssues(Array.isArray(data) ? data as Issue[] : []);
  }, [user?.id, status]);

  useEffect(() => { if (ready) void load(); }, [ready, load]);

  async function review(issue: Issue) {
    const decision = decisionById[issue.id] || "needs_more_info";
    const note = (noteById[issue.id] || "").trim();
    if (note.length < 15 || note.length > 1500) {
      toast.error("Add a review note between 15 and 1,500 characters.");
      return;
    }
    setBusyId(issue.id);
    const { error } = await (supabase as any).rpc("admin_review_store_order_issue", {
      p_issue_id: issue.id,
      p_decision: decision,
      p_note: note,
    });
    setBusyId("");
    if (error) {
      toast.error(error.message || "The review could not be saved.");
      return;
    }
    toast.success("Order issue review saved and recorded in the admin audit log.");
    await load();
  }

  if (!ready || loading) {
    return <div className="py-12 text-center text-sm text-muted-foreground">Loading order issue review…</div>;
  }
  if (!user) {
    return <Panel className="space-y-2"><ShieldCheck className="h-6 w-6" /><h1 className="text-lg font-semibold">Administrator sign-in required</h1><p className="text-sm text-muted-foreground">Sign in with an authorized NEXORA administrator account.</p></Panel>;
  }
  if (denied) {
    return <Panel className="space-y-2"><ShieldCheck className="h-6 w-6 text-destructive" /><h1 className="text-lg font-semibold">Access restricted</h1><p className="text-sm text-muted-foreground">This review queue is available only to authorized platform administrators.</p></Panel>;
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 pb-8">
      <PageHeader
        title="Marketplace order issues"
        subtitle="Review customer cases, record decisions and keep a complete audit trail."
        action={<Button size="sm" variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" />Refresh</Button>}
      />
      <Panel className="space-y-2 border-amber-500/20 bg-amber-500/[0.06]">
        <div className="flex items-center gap-2 text-sm font-semibold"><AlertCircle className="h-4 w-4 text-amber-400" />Refund decisions do not send money</div>
        <p className="text-xs leading-relaxed text-muted-foreground">Approving a refund records an administrator decision as pending manual processing. It does not call Paystack, reverse a payment, or change the payment status. A separate verified refund-processing workflow is still required.</p>
      </Panel>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter order issues">
        {["all", "open", "under_review", "resolved", "closed"].map((value) => (
          <button key={value} type="button" onClick={() => setStatus(value)} className={`rounded-full border px-3 py-2 text-xs font-semibold transition ${status === value ? "border-violet-400/50 bg-violet-500/15 text-violet-200" : "border-white/10 text-muted-foreground"}`}>
            {value === "all" ? "All cases" : value.replace("_", " ")}
          </button>
        ))}
      </div>
      {issues.length === 0 ? (
        <Panel><p className="py-6 text-center text-sm text-muted-foreground">No order issues in this view.</p></Panel>
      ) : issues.map((issue) => (
        <Panel key={issue.id} className="space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-semibold">{issue.order_reference} · {issue.request_type.replace(/_/g, " ")}</p>
              <p className="text-xs text-muted-foreground">{issue.buyer_name} · @{issue.buyer_handle || "buyer"} → {issue.merchant_name} · @{issue.merchant_handle || "merchant"}</p>
            </div>
            <span className="rounded-full border border-white/10 px-2.5 py-1 text-[11px] font-semibold">{issue.status.replace(/_/g, " ")}</span>
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            <div><p className="text-muted-foreground">Order total</p><p className="font-semibold">{money(issue.total_amount)}</p></div>
            <div><p className="text-muted-foreground">Payment</p><p className="font-semibold">{issue.payment_status}</p></div>
            <div><p className="text-muted-foreground">Fulfillment</p><p className="font-semibold">{issue.fulfillment_status}</p></div>
            <div><p className="text-muted-foreground">Submitted</p><p className="font-semibold">{new Date(issue.created_at).toLocaleDateString()}</p></div>
          </div>
          <div className="rounded-xl border border-white/10 bg-black/10 p-3"><p className="mb-1 text-[11px] font-semibold text-muted-foreground">CUSTOMER DESCRIPTION</p><p className="whitespace-pre-wrap text-sm">{issue.description}</p></div>
          {issue.merchant_response && <div className="rounded-xl border border-sky-400/15 bg-sky-400/[0.05] p-3"><p className="mb-1 text-[11px] font-semibold text-sky-300">MERCHANT RESPONSE</p><p className="whitespace-pre-wrap text-sm">{issue.merchant_response}</p></div>}
          {issue.admin_decision && <div className="rounded-xl border border-white/10 p-3 text-xs"><p className="font-semibold">Previous decision: {issue.admin_decision.replace(/_/g, " ")}</p><p className="mt-1 whitespace-pre-wrap text-muted-foreground">{issue.admin_note}</p></div>}
          {["open", "under_review"].includes(issue.status) && (
            <div className="space-y-2 border-t border-white/10 pt-3">
              <label className="block text-xs font-semibold">Administrator decision
                <select value={decisionById[issue.id] || "needs_more_info"} onChange={(e) => setDecisionById((current) => ({ ...current, [issue.id]: e.target.value }))} className="mt-1.5 w-full rounded-xl border border-white/10 bg-background px-3 py-2.5 text-sm">
                  {decisions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <label className="block text-xs font-semibold">Review note
                <textarea value={noteById[issue.id] || ""} onChange={(e) => setNoteById((current) => ({ ...current, [issue.id]: e.target.value }))} minLength={15} maxLength={1500} rows={3} placeholder="Record the evidence reviewed and the reason for this decision…" className="mt-1.5 w-full resize-y rounded-xl border border-white/10 bg-background px-3 py-2.5 text-sm" />
              </label>
              <Button className="w-full sm:w-auto" onClick={() => void review(issue)} disabled={busyId === issue.id}>{busyId === issue.id ? "Saving review…" : "Save audited decision"}</Button>
            </div>
          )}
        </Panel>
      ))}
    </div>
  );
}
