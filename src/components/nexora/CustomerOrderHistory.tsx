import { useCallback, useEffect, useState } from "react";
import { ClipboardList, LoaderCircle, RefreshCw, PackageCheck, Truck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { isSafeTrackingUrl } from "@/components/nexora/storeOrderTracking";

type CustomerOrder = {
  id: string; order_reference: string; total_amount: number; payment_status: string;
  fulfillment_status: string; created_at: string; shipping_carrier: string | null;
  tracking_number: string | null; tracking_url: string | null; shipped_at: string | null; delivered_at: string | null;
};
type CustomerLine = { id: string; order_id: string; product_name: string; quantity: number; line_total_kes: number; selected_variant: string | null; };
type SupportCase = { id: string; order_id: string; reason: string; description: string; status: string; staff_response: string | null; merchant_response: string | null; created_at: string; };
const issueReasons = [
  { value: "not_received", label: "Order not received" },
  { value: "damaged", label: "Item arrived damaged" },
  { value: "wrong_item", label: "Wrong item received" },
  { value: "not_as_described", label: "Item differs from description" },
  { value: "payment_problem", label: "Payment or duplicate charge" },
  { value: "other", label: "Other order issue" },
];

const kes = (amount: number) => "KES " + Number(amount).toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function CustomerOrderHistory() {
  const [orders,setOrders] = useState<CustomerOrder[]>([]);
  const [lines,setLines] = useState<CustomerLine[]>([]);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState("");
  const [supportCases,setSupportCases] = useState<SupportCase[]>([]);
  const [reportingOrder,setReportingOrder] = useState<string | null>(null);
  const [issueReason,setIssueReason] = useState("not_received");
  const [issueDescription,setIssueDescription] = useState("");
  const [submittingIssue,setSubmittingIssue] = useState(false);
  const [issueNotice,setIssueNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    const {data:authData,error:authError} = await supabase.auth.getUser();
    if(authError || !authData.user){setOrders([]);setLines([]);setError("Sign in to view your purchases.");setLoading(false);return;}
    const {data,error:queryError} = await (supabase as any).from("store_orders")
      .select("id,order_reference,total_amount,payment_status,fulfillment_status,created_at,shipping_carrier,tracking_number,tracking_url,shipped_at,delivered_at")
      .eq("buyer_id",authData.user.id).order("created_at",{ascending:false}).limit(30);
    if(queryError){setOrders([]);setLines([]);setError("Your order history could not be loaded.");setLoading(false);return;}
    const rows=(data??[]) as CustomerOrder[];setOrders(rows);
    if(rows.length){
      const {data:caseRows,error:caseError}=await (supabase as any).from("store_order_support_cases")
        .select("id,order_id,reason,description,status,staff_response,merchant_response,created_at")
        .in("order_id",rows.map(x=>x.id)).order("created_at",{ascending:false});
      if(!caseError) setSupportCases((caseRows??[]) as SupportCase[]);
      else setSupportCases([]);
    }else setSupportCases([]);
    if(rows.length){
      const {data:itemRows,error:itemError}=await (supabase as any).from("store_order_items")
        .select("id,order_id,product_name,quantity,line_total_kes,selected_variant").in("order_id",rows.map(x=>x.id));
      if(itemError){setLines([]);setError("Some order details could not be loaded.");}
      else setLines((itemRows??[]) as CustomerLine[]);
    }else setLines([]);
    setLoading(false);
  },[]);
  useEffect(()=>{void load();},[load]);

  const submitIssue = async (orderId: string) => {
    if(issueDescription.trim().length < 20 || issueDescription.trim().length > 2000){
      setIssueNotice("Please describe the issue in 20–2,000 characters."); return;
    }
    setSubmittingIssue(true); setIssueNotice("");
    const {error:submitError}=await (supabase as any).rpc("create_store_order_support_case",{
      p_order_id:orderId,p_reason:issueReason,p_description:issueDescription.trim()
    });
    setSubmittingIssue(false);
    if(submitError){setIssueNotice(submitError.message || "Your support request could not be submitted.");return;}
    setIssueNotice("Your support request was submitted. Nexora will review it.");
    setIssueDescription("");setReportingOrder(null);
    await load();
  };

  return <section className="mt-4 rounded-2xl border border-violet-300/15 bg-[#0b0d1a] p-3 text-white" aria-label="Your marketplace purchases">
    <div className="mb-3 flex items-center justify-between gap-2">
      <div className="flex items-center gap-2"><span className="rounded-lg bg-violet-300/10 p-2"><ClipboardList className="h-4 w-4 text-violet-200"/></span><div><h3 className="text-sm font-semibold">Your purchases</h3><p className="text-[10px] text-slate-400">Order history, tracking and fulfilment updates</p></div></div>
      <button type="button" onClick={()=>void load()} disabled={loading} aria-label="Refresh purchase history" className="rounded-lg border border-white/10 p-2 text-slate-300"><RefreshCw className={"h-3.5 w-3.5 "+(loading?"animate-spin":"")}/></button>
    </div>
    {error && <p role="alert" className="mb-2 rounded-lg border border-rose-300/20 bg-rose-300/10 p-2 text-xs text-rose-100">{error}</p>}
    {loading?<p className="py-5 text-center text-xs text-slate-400"><LoaderCircle className="mr-2 inline h-4 w-4 animate-spin"/>Loading purchases…</p>
      :orders.length===0?<div className="rounded-lg border border-dashed border-white/10 p-5 text-center"><PackageCheck className="mx-auto h-6 w-6 text-slate-500"/><p className="mt-2 text-xs font-semibold">No purchases yet</p><p className="mt-1 text-[10px] text-slate-400">Your marketplace orders will appear here after checkout.</p></div>
      :<div className="space-y-2">{orders.map(order=><article key={order.id} className="rounded-lg border border-white/10 bg-white/[0.025] p-3">
        <div className="flex items-start justify-between gap-2"><div><p className="text-xs font-semibold">{order.order_reference}</p><p className="mt-0.5 text-[9px] text-slate-500">{new Date(order.created_at).toLocaleString("en-KE")}</p></div><span className={"rounded-full px-2 py-1 text-[9px] font-semibold "+(order.payment_status==="paid"?"bg-emerald-300/10 text-emerald-200":order.payment_status==="failed"?"bg-rose-300/10 text-rose-200":"bg-amber-300/10 text-amber-200")}>{order.payment_status}</span></div>
        <div className="my-2 space-y-1">{lines.filter(line=>line.order_id===order.id).map(line=><div key={line.id} className="flex justify-between gap-2 text-[10px]"><span className="text-slate-300">{line.quantity} × {line.product_name}{line.selected_variant?" · "+line.selected_variant:""}</span><span className="shrink-0 text-slate-400">{kes(line.line_total_kes)}</span></div>)}</div>
        <div className="flex items-center justify-between border-t border-white/10 pt-2"><strong className="text-xs text-cyan-100">{kes(order.total_amount)}</strong><span className="text-[10px] capitalize text-slate-400">{order.fulfillment_status.replaceAll("_"," ")}</span></div>
        {(order.shipping_carrier || order.tracking_number) && <div className="mt-2 rounded-lg border border-cyan-300/10 bg-cyan-300/[0.04] p-2"><p className="flex items-center gap-1.5 text-[10px] font-semibold text-cyan-100"><Truck className="h-3 w-3"/>{order.shipping_carrier || "Delivery"} · {order.tracking_number || "Tracking pending"}</p>{order.tracking_url && isSafeTrackingUrl(order.tracking_url) && <a href={order.tracking_url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-[10px] text-cyan-200 underline">Track package ↗</a>}{order.shipped_at && <p className="mt-1 text-[9px] text-slate-400">Shipped {new Date(order.shipped_at).toLocaleString("en-KE")}</p>}{order.delivered_at && <p className="mt-1 text-[9px] text-emerald-200">Delivered {new Date(order.delivered_at).toLocaleString("en-KE")}</p>}</div>}
        <div className="mt-2 border-t border-white/10 pt-2">
          {supportCases.filter(item=>item.order_id===order.id).map(item=><div key={item.id} className="mb-2 rounded-lg border border-violet-300/15 bg-violet-300/[0.04] p-2"><p className="text-[10px] font-semibold text-violet-100">Support request · {item.status.replaceAll("_"," ")}</p><p className="mt-1 text-[10px] text-slate-300">{issueReasons.find(reason=>reason.value===item.reason)?.label || "Order issue"}</p>{item.merchant_response && <p className="mt-1 text-[10px] text-slate-300">Merchant response: {item.merchant_response}</p>}{item.staff_response && <p className="mt-1 text-[10px] text-slate-400">Nexora support: {item.staff_response}</p>}</div>)}
          {supportCases.some(item=>item.order_id===order.id && ["submitted","under_review"].includes(item.status))
            ? <p className="text-[10px] text-violet-200">Your issue is awaiting review.</p>
            : <button type="button" onClick={()=>{setReportingOrder(reportingOrder===order.id?null:order.id);setIssueNotice("");}} className="rounded-lg border border-violet-300/20 px-3 py-2 text-[10px] font-semibold text-violet-100">Report an order problem</button>}
          {reportingOrder===order.id && <div className="mt-2 space-y-2 rounded-lg border border-white/10 bg-black/20 p-2">
            <label className="block text-[10px] text-slate-300">What went wrong?<select value={issueReason} onChange={event=>setIssueReason(event.target.value)} className="mt-1 w-full rounded-lg border border-white/10 bg-[#151729] p-2 text-xs text-white">{issueReasons.map(reason=><option key={reason.value} value={reason.value}>{reason.label}</option>)}</select></label>
            <label className="block text-[10px] text-slate-300">Describe the issue<textarea value={issueDescription} onChange={event=>setIssueDescription(event.target.value)} minLength={20} maxLength={2000} rows={3} placeholder="Include relevant details (20–2,000 characters)…" className="mt-1 w-full rounded-lg border border-white/10 bg-[#151729] p-2 text-xs text-white placeholder:text-slate-500"/></label>
            <div className="flex items-center justify-between gap-2"><span className="text-[9px] text-slate-500">{issueDescription.length}/2,000</span><button type="button" disabled={submittingIssue} onClick={()=>void submitIssue(order.id)} className="rounded-lg bg-violet-300 px-3 py-2 text-[10px] font-bold text-[#10101b] disabled:opacity-50">{submittingIssue?"Submitting…":"Submit request"}</button></div>
          </div>}
        </div>}
      </article>)}</div>}
  </section>;
}
