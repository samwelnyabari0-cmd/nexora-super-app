import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, ChevronRight, ClipboardList, LoaderCircle, PackageCheck, RefreshCw, Truck, MessageSquareWarning } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { getShippingDetailsError, isSafeTrackingUrl, type ShippingDraft } from "@/components/nexora/storeOrderTracking";

type Order = {
  id: string; order_reference: string; buyer_id: string; business_id: string;
  total_amount: number; payment_status: string; fulfillment_status: string; created_at: string;
  shipping_carrier: string | null; tracking_number: string | null; tracking_url: string | null;
};
type OrderIssue = { id: string; order_id: string; request_type: string; description: string; status: string; merchant_response: string | null; created_at: string };
type Line = {
  id: string; order_id: string; product_name: string; quantity: number;
  unit_price_kes: number; line_total_kes: number; selected_variant: string | null;
  product_type: "physical" | "service";
};

const money = (value: number) => "KES " + Number(value).toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nextStep: Record<string, { label: string; status: string }> = {
  unfulfilled: { label: "Start processing", status: "processing" },
  processing: { label: "Mark as shipped", status: "shipped" },
  shipped: { label: "Mark delivered", status: "delivered" },
};
const emptyDraft: ShippingDraft = { carrier: "", trackingNumber: "", trackingUrl: "" };

export function MerchantOrderManagement() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [issues, setIssues] = useState<OrderIssue[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [shippingDrafts, setShippingDrafts] = useState<Record<string, ShippingDraft>>({});
  const [issueReplies, setIssueReplies] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) {
      setOrders([]); setLines([]); setIssues([]); setError("Sign in to view your merchant orders."); setLoading(false); return;
    }
    const { data, error: queryError } = await (supabase as any)
      .from("store_orders")
      .select("id,order_reference,buyer_id,business_id,total_amount,payment_status,fulfillment_status,created_at,shipping_carrier,tracking_number,tracking_url")
      .eq("business_id", authData.user.id)
      .order("created_at", { ascending: false })
      .limit(50);
    if (queryError) {
      setOrders([]); setLines([]); setIssues([]); setError("Orders could not be loaded. Check your merchant access.");
      setLoading(false); return;
    }
    const rows = (data ?? []) as Order[];
    setOrders(rows);
    if (rows.length) {
      const { data: itemRows, error: itemError } = await (supabase as any)
        .from("store_order_items")
        .select("id,order_id,product_name,quantity,unit_price_kes,line_total_kes,selected_variant,product_type")
        .in("order_id", rows.map((row) => row.id));
      if (itemError) { setLines([]); setError("Order details could not be loaded."); }
      else setLines((itemRows ?? []) as Line[]);
    } else setLines([]);
    if (rows.length) {
      const { data: issueRows, error: issueError } = await (supabase as any)
        .from("store_order_issues")
        .select("id,order_id,request_type,description,status,merchant_response,created_at")
        .eq("business_id", authData.user.id)
        .order("created_at", { ascending: false })
        .limit(50);
      if (issueError) setError("Customer support requests could not be loaded.");
      else setIssues((issueRows ?? []) as OrderIssue[]);
    } else setIssues([]);
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const updateDraft = (orderId: string, field: keyof ShippingDraft, value: string) => {
    setShippingDrafts((current) => ({
      ...current,
      [orderId]: { ...emptyDraft, ...current[orderId], [field]: value },
    }));
  };

  const replyToIssue = async (issue: OrderIssue) => {
    const response = (issueReplies[issue.id] ?? "").trim();
    if (response.length < 15 || response.length > 1500) {
      setError("Merchant replies must be 15–1,500 characters.");
      return;
    }
    if (busyId) return;
    setBusyId(issue.id); setError(""); setMessage("");
    const { data, error: replyError } = await (supabase as any).rpc("respond_to_store_order_issue", {
      p_issue_id: issue.id,
      p_response: response,
    });
    if (replyError || !data?.success) {
      setError(replyError?.message || "Your reply could not be sent.");
    } else {
      setMessage("Your reply was sent to the buyer. Refunds and case resolution remain under Nexora review.");
      setIssueReplies(current => ({ ...current, [issue.id]: "" }));
      await load();
    }
    setBusyId("");
  };

  const advance = async (order: Order) => {
    const step = nextStep[order.fulfillment_status];
    if (!step || busyId) return;
    const orderLines = lines.filter((line) => line.order_id === order.id);
    const draft = shippingDrafts[order.id] ?? emptyDraft;
    if (step.status === "shipped") {
      const validationError = getShippingDetailsError(orderLines, draft);
      if (validationError) { setError(validationError); return; }
    }
    setBusyId(order.id); setError(""); setMessage("");
    const { data, error: actionError } = await (supabase as any).rpc("advance_store_order_fulfillment", {
      p_order_id: order.id,
      p_next_status: step.status,
      p_shipping_carrier: draft.carrier?.trim() || null,
      p_tracking_number: draft.trackingNumber?.trim() || null,
      p_tracking_url: draft.trackingUrl?.trim() || null,
    });
    if (actionError || !data?.success) setError(actionError?.message || "The order status could not be updated.");
    else { setMessage(order.order_reference + " updated. The customer has been notified."); await load(); }
    setBusyId("");
  };

  return <section className="mt-3 rounded-xl border border-white/10 bg-black/20 p-3" aria-label="Merchant orders and fulfilment">
    <div className="mb-3 flex items-center justify-between gap-2">
      <div className="flex items-center gap-2"><span className="rounded-lg bg-cyan-300/10 p-2"><ClipboardList className="h-4 w-4 text-cyan-200"/></span><div><h3 className="text-sm font-semibold">Orders & fulfilment</h3><p className="text-[10px] text-slate-400">Paid orders · latest 50</p></div></div>
      <button type="button" onClick={() => void load()} disabled={loading} className="rounded-lg border border-white/10 p-2 text-slate-300 hover:bg-white/5" aria-label="Refresh orders"><RefreshCw className={"h-3.5 w-3.5 " + (loading ? "animate-spin" : "")}/></button>
    </div>
    {error && <p role="alert" className="mb-2 rounded-lg border border-rose-300/20 bg-rose-300/10 p-2 text-xs text-rose-100">{error}</p>}
    {message && <p role="status" className="mb-2 rounded-lg border border-emerald-300/20 bg-emerald-300/10 p-2 text-xs text-emerald-100">{message}</p>}
    {loading ? <p className="py-6 text-center text-xs text-slate-400"><LoaderCircle className="mr-2 inline h-4 w-4 animate-spin"/>Loading orders…</p>
      : orders.length === 0 ? <div className="rounded-lg border border-dashed border-white/10 p-5 text-center"><PackageCheck className="mx-auto h-6 w-6 text-slate-500"/><p className="mt-2 text-xs font-semibold">No orders yet</p><p className="mt-1 text-[10px] text-slate-400">Customer purchases will appear here after checkout begins.</p></div>
      : <div className="space-y-2">{orders.map((order) => {
        const orderLines = lines.filter((line) => line.order_id === order.id);
        const step = nextStep[order.fulfillment_status];
        const draft = shippingDrafts[order.id] ?? emptyDraft;
        return <article key={order.id} className="rounded-lg border border-white/10 bg-white/[0.025] p-3">
          <div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="truncate text-xs font-semibold text-white">{order.order_reference}</p><p className="mt-0.5 text-[9px] text-slate-500">{new Date(order.created_at).toLocaleString("en-KE")}</p></div><span className={"shrink-0 rounded-full px-2 py-1 text-[9px] font-semibold " + (order.payment_status === "paid" ? "bg-emerald-300/10 text-emerald-200" : "bg-amber-300/10 text-amber-200")}>{order.payment_status}</span></div>
          <div className="my-2 space-y-1">{orderLines.map((line) => <div key={line.id} className="flex items-start justify-between gap-2 text-[10px]"><span className="min-w-0 text-slate-300">{line.quantity} × {line.product_name}{line.selected_variant ? " · " + line.selected_variant : ""}</span><span className="shrink-0 text-slate-400">{money(line.line_total_kes)}</span></div>)}</div>
          {issues.filter(issue => issue.order_id === order.id).map(issue => <div key={issue.id} className="my-2 rounded-lg border border-violet-300/15 bg-violet-300/[0.04] p-2"><p className="flex items-center gap-1.5 text-[10px] font-semibold text-violet-100"><MessageSquareWarning className="h-3 w-3"/>{issue.request_type.replaceAll("_"," ")} · {issue.status.replaceAll("_"," ")}</p><p className="mt-1 whitespace-pre-wrap text-[10px] text-slate-300">{issue.description}</p>{issue.merchant_response && <p className="mt-2 rounded-md bg-black/20 p-2 text-[10px] text-cyan-100">Your reply: {issue.merchant_response}</p>}{["open","under_review"].includes(issue.status) && <div className="mt-2 space-y-2"><textarea value={issueReplies[issue.id] ?? ""} onChange={event => setIssueReplies(current => ({...current,[issue.id]:event.target.value}))} rows={2} maxLength={1500} placeholder="Reply to the buyer (15–1,500 characters)…" className="w-full rounded-lg border border-white/10 bg-black/30 px-2.5 py-2 text-[10px] text-white placeholder:text-slate-600"/><div className="flex justify-end"><button type="button" disabled={busyId === issue.id} onClick={() => void replyToIssue(issue)} className="rounded-lg border border-violet-300/25 bg-violet-300/10 px-3 py-2 text-[10px] font-semibold text-violet-100 disabled:opacity-50">{busyId === issue.id ? "Sending…" : issue.merchant_response ? "Update reply" : "Reply to buyer"}</button></div></div>}<p className="mt-1 text-[9px] text-slate-500">Customer request · {new Date(issue.created_at).toLocaleString("en-KE")}</p></div>)}
          {order.fulfillment_status === "shipped" || order.fulfillment_status === "delivered" ? (order.tracking_number || order.shipping_carrier) && <div className="mb-2 rounded-lg border border-cyan-300/10 bg-cyan-300/[0.04] p-2 text-[10px] text-slate-300"><p className="font-semibold text-cyan-100">{order.shipping_carrier || "Delivery"} · {order.tracking_number || "Tracking pending"}</p>{order.tracking_url && isSafeTrackingUrl(order.tracking_url) && <a href={order.tracking_url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-cyan-200 underline">Open tracking link</a>}</div> : null}
          {order.payment_status === "paid" && step?.status === "shipped" && <div className="mb-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="text-[10px] text-slate-400">Delivery carrier<input value={draft.carrier ?? ""} onChange={(event) => updateDraft(order.id,"carrier",event.target.value)} maxLength={80} placeholder="e.g. G4S, Fargo" className="mt-1 w-full rounded-lg border border-white/10 bg-black/30 px-2.5 py-2 text-xs text-white placeholder:text-slate-600"/></label>
            <label className="text-[10px] text-slate-400">Tracking number<input value={draft.trackingNumber ?? ""} onChange={(event) => updateDraft(order.id,"trackingNumber",event.target.value)} maxLength={120} placeholder="Courier reference" className="mt-1 w-full rounded-lg border border-white/10 bg-black/30 px-2.5 py-2 text-xs text-white placeholder:text-slate-600"/></label>
            <label className="text-[10px] text-slate-400 sm:col-span-2">Tracking link (optional)<input type="url" value={draft.trackingUrl ?? ""} onChange={(event) => updateDraft(order.id,"trackingUrl",event.target.value)} maxLength={1000} placeholder="https://…" className="mt-1 w-full rounded-lg border border-white/10 bg-black/30 px-2.5 py-2 text-xs text-white placeholder:text-slate-600"/></label>
          </div>}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2"><div><p className="text-xs font-bold text-cyan-100">{money(order.total_amount)}</p><p className="mt-0.5 flex items-center gap-1 text-[9px] capitalize text-slate-400"><Truck className="h-3 w-3"/>{order.fulfillment_status.replaceAll("_"," ")}</p></div>
            {order.payment_status === "paid" && step ? <button type="button" disabled={busyId === order.id} onClick={() => void advance(order)} className="inline-flex items-center gap-1 rounded-lg border border-cyan-300/25 bg-cyan-300/10 px-2.5 py-2 text-[10px] font-semibold text-cyan-100 disabled:opacity-50">{busyId === order.id ? <LoaderCircle className="h-3 w-3 animate-spin"/> : <ChevronRight className="h-3 w-3"/>}{busyId === order.id ? "Updating…" : step.label}</button> : order.fulfillment_status === "delivered" ? <span className="inline-flex items-center gap-1 text-[10px] text-emerald-200"><CheckCircle2 className="h-3 w-3"/>Complete</span> : null}
          </div>
        </article>;
      })}</div>}
    <p className="mt-2 text-[9px] leading-relaxed text-slate-500">Physical shipments require a carrier and tracking number. Buyers receive an in-app notification when an order moves through fulfilment. Payment status and amounts remain webhook-controlled.</p>
  </section>;
}
