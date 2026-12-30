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

const kes = (amount: number) => "KES " + Number(amount).toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function CustomerOrderHistory() {
  const [orders,setOrders] = useState<CustomerOrder[]>([]);
  const [lines,setLines] = useState<CustomerLine[]>([]);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState("");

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
      const {data:itemRows,error:itemError}=await (supabase as any).from("store_order_items")
        .select("id,order_id,product_name,quantity,line_total_kes,selected_variant").in("order_id",rows.map(x=>x.id));
      if(itemError){setLines([]);setError("Some order details could not be loaded.");}
      else setLines((itemRows??[]) as CustomerLine[]);
    }else setLines([]);
    setLoading(false);
  },[]);
  useEffect(()=>{void load();},[load]);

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
      </article>)}</div>}
  </section>;
}
