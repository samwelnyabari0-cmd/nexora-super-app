import { useEffect, useState } from "react";
import { Package, Store, Tag, X, Minus, Plus, ShoppingBag, LoaderCircle, Trash2, ShoppingCart } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { createStoreOrder, initializeStoreCheckout } from "@/lib/paystack.functions";
import { CustomerOrderHistory } from "@/components/nexora/CustomerOrderHistory";

type Listing = {
  id: string; business_id: string; name: string; description: string; category: string;
  product_type: "physical" | "service"; price_kes: number; compare_at_price_kes: number | null;
  inventory_quantity: number; image_url: string | null; image_path: string | null; variants: string[];
};
const imageFor = (item: Listing) => item.image_url || (item.image_path ? supabase.storage.from("merchant-products").getPublicUrl(item.image_path).data.publicUrl : null);
const kes = (amount: number) => "KES " + Number(amount).toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
type CartLine = { item: Listing; quantity: number; variant: string };
const CART_STORAGE_KEY = "nexora_merchant_cart_v1";

function isPersistedCartLine(value: unknown): value is CartLine {
  if (!value || typeof value !== "object") return false;
  const line = value as Partial<CartLine>;
  const item = line.item as Partial<Listing> | undefined;
  return !!item
    && typeof item.id === "string"
    && typeof item.business_id === "string"
    && typeof item.name === "string"
    && typeof item.description === "string"
    && typeof item.category === "string"
    && (item.product_type === "physical" || item.product_type === "service")
    && Number.isFinite(Number(item.price_kes))
    && Number(item.price_kes) > 0
    && Number.isFinite(Number(item.inventory_quantity))
    && Array.isArray(item.variants)
    && item.variants.every((option) => typeof option === "string")
    && Number.isInteger(line.quantity)
    && Number(line.quantity) >= 1
    && Number(line.quantity) <= 99
    && typeof line.variant === "string";
}

export function MerchantStorefront({ search = "" }: { search?: string }) {
  const [items, setItems] = useState<Listing[]>([]);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState("All");
  const [selected, setSelected] = useState<Listing | null>(null);
  const [categories, setCategories] = useState<string[]>(["All"]);
  const [quantity, setQuantity] = useState(1);
  const [variant, setVariant] = useState("");
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutError, setCheckoutError] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [cartReady, setCartReady] = useState(false);

  // Restore the shopper's cart after refresh without touching browser storage during SSR.
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(CART_STORAGE_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) setCart(parsed.filter(isPersistedCartLine).slice(0, 20));
      }
    } catch {
      try { window.localStorage.removeItem(CART_STORAGE_KEY); } catch { /* Storage may be unavailable. */ }
    }
    setCartReady(true);
  }, []);

  useEffect(() => {
    if (!cartReady) return;
    try {
      if (cart.length) window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
      else window.localStorage.removeItem(CART_STORAGE_KEY);
    } catch {
      // Checkout remains available if browser storage is disabled or full.
    }
  }, [cart, cartReady]);

  useEffect(() => {
    let live = true;
    const load = async () => {
      setLoading(true);
      let request = (supabase as any).from("merchant_products").select("id,business_id,name,description,category,product_type,price_kes,compare_at_price_kes,inventory_quantity,image_url,image_path,variants").eq("status","active").order("created_at",{ascending:false}).limit(120);
      const term = search.trim();
      if (term.length >= 2) request = request.or("name.ilike.%"+term+"%,description.ilike.%"+term+"%,category.ilike.%"+term+"%");
      const { data, error } = await request;
      if (!live) return;
      if (error) { console.error("Storefront listings failed", error); setItems([]); }
      else {
        const rows = (data ?? []) as Listing[];
        setItems(rows);
        setCategories(["All", ...Array.from(new Set(rows.map((row) => row.category).filter(Boolean))).sort()]);
      }
      setLoading(false);
    };
    void load();
    return () => { live = false; };
  }, [search]);

  const visible = items.filter((item) => (category === "All" || item.category === category) && (item.product_type === "service" || item.inventory_quantity > 0));
  const openProduct = (item: Listing) => {
    setSelected(item);
    setQuantity(1);
    setVariant(item.variants?.length === 1 ? item.variants[0] : "");
    setCheckoutError("");
  };
  const addToCart = () => {
    if (!selected || checkoutBusy) return;
    if (cart.length && cart[0].item.business_id !== selected.business_id) {
      setCheckoutError("Checkout is per merchant. Finish or clear your current merchant cart before adding from another store.");
      return;
    }
    const existing = cart.find((line) => line.item.id === selected.id && line.variant === variant);
    const nextQuantity = (existing?.quantity ?? 0) + quantity;
    if (selected.product_type === "physical" && nextQuantity > selected.inventory_quantity) {
      setCheckoutError("Your cart quantity exceeds the available stock.");
      return;
    }
    setCart((current) => existing
      ? current.map((line) => line.item.id === selected.id && line.variant === variant ? { ...line, quantity: nextQuantity } : line)
      : [...current, { item: selected, quantity, variant }]);
    setCheckoutError("");
    setSelected(null);
  };
  const cartTotal = cart.reduce((sum, line) => sum + Number(line.item.price_kes) * line.quantity, 0);
  const cartCount = cart.reduce((sum, line) => sum + line.quantity, 0);
  const startCheckout = async () => {
    if (!cart.length || checkoutBusy) return;
    setCheckoutBusy(true);
    setCheckoutError("");
    try {
      const businessId = cart[0].item.business_id;
      const created = await createStoreOrder({ data: {
        businessId,
        items: cart.map((line) => ({ productId: line.item.id, quantity: line.quantity, variant: line.variant || undefined })),
      } });
      if (!created.success) throw new Error(created.error || "Could not create order.");
      const checkout = await initializeStoreCheckout({ data: {
        businessId,
        orderReference: created.orderReference,
        amount: created.totalAmountKes,
        kind: "store_order",
      } });
      if (!checkout.success || !checkout.authorizationUrl) throw new Error(checkout.error || "Could not open secure checkout.");
      window.location.assign(checkout.authorizationUrl);
    } catch (error) {
      setCheckoutError(error instanceof Error ? error.message : "Checkout could not be started.");
      setCheckoutBusy(false);
    }
  };

  return <section className="space-y-3" aria-label="NEXORA merchant storefront">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="flex items-center gap-2 text-sm font-bold"><Store className="h-4 w-4 text-cyan-300"/>NEXORA Marketplace</p><p className="text-[10px] text-slate-400">Published products and services from merchants.</p></div><span className="rounded-full border border-emerald-300/20 bg-emerald-300/10 px-2 py-1 text-[9px] text-emerald-200">{visible.length} listings</span></div>
    {cart.length > 0 && <div className="rounded-xl border border-cyan-300/20 bg-cyan-300/[0.04] p-3">
      <div className="mb-2 flex items-center justify-between gap-2"><div className="flex items-center gap-2"><ShoppingCart className="h-4 w-4 text-cyan-200"/><div><p className="text-xs font-semibold text-white">Your cart · {cartCount} items</p><p className="text-[9px] text-slate-400">One merchant per secure checkout</p></div></div><button type="button" disabled={checkoutBusy} onClick={() => setCart([])} className="text-[10px] text-slate-400 underline">Clear cart</button></div>
      <div className="space-y-2">{cart.map((line) => <div key={line.item.id + ":" + line.variant} className="flex items-center justify-between gap-2 border-t border-white/10 pt-2">
        <div className="min-w-0"><p className="truncate text-[11px] font-medium text-white">{line.item.name}</p><p className="text-[9px] text-slate-400">{line.quantity} × {kes(line.item.price_kes)}{line.variant ? " · " + line.variant : ""}</p></div>
        <div className="flex shrink-0 items-center gap-2"><strong className="text-[11px] text-cyan-100">{kes(Number(line.item.price_kes)*line.quantity)}</strong><button type="button" disabled={checkoutBusy} aria-label={"Remove " + line.item.name} onClick={() => setCart((current) => current.filter((entry) => !(entry.item.id === line.item.id && entry.variant === line.variant)))} className="rounded-md p-1.5 text-slate-400 hover:bg-rose-300/10 hover:text-rose-200"><Trash2 className="h-3.5 w-3.5"/></button></div>
      </div>)}</div>
      <div className="mt-2 flex items-center justify-between border-t border-white/10 pt-2"><span className="text-[10px] text-slate-400">Cart subtotal</span><strong className="text-sm text-cyan-100">{kes(cartTotal)}</strong></div>
      {checkoutError && <p role="alert" className="mt-2 rounded-lg border border-rose-300/20 bg-rose-300/10 p-2 text-xs text-rose-100">{checkoutError}</p>}
      <button type="button" disabled={checkoutBusy} onClick={startCheckout} className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-500 to-cyan-500 px-4 py-3 text-xs font-bold text-white disabled:opacity-50">{checkoutBusy?<LoaderCircle className="h-4 w-4 animate-spin"/>:<ShoppingBag className="h-4 w-4"/>}{checkoutBusy?"Preparing secure checkout…":"Checkout securely · "+kes(cartTotal)}</button>
      <p className="mt-1 text-center text-[9px] text-slate-500">Final prices, merchant fees and stock are validated by Nexora before payment.</p>
    </div>}
    <div className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]">{categories.map((value) => <button key={value} type="button" onClick={() => setCategory(value)} aria-pressed={category===value} className={"shrink-0 rounded-full border px-3 py-1.5 text-[10px] font-semibold "+(category===value?"border-cyan-300/50 bg-cyan-300/10 text-cyan-100":"border-white/10 bg-white/[0.03] text-slate-400")}>{value}</button>)}</div>
    {loading ? <p className="py-10 text-center text-xs text-slate-400">Loading live listings…</p> : visible.length === 0 ? <div className="rounded-xl border border-dashed border-white/10 p-8 text-center"><Package className="mx-auto h-7 w-7 text-slate-500"/><p className="mt-2 text-sm font-semibold">No published listings yet</p><p className="mt-1 text-xs text-slate-400">Verified merchants’ active products will appear here.</p></div> :
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">{visible.map((item) => { const image=imageFor(item); return <button key={item.id} type="button" onClick={() => openProduct(item)} className="min-w-0 overflow-hidden rounded-xl border border-white/10 bg-white/[0.035] text-left transition hover:border-cyan-300/30">
        <div className="aspect-square overflow-hidden bg-gradient-to-br from-violet-500/20 to-cyan-500/10">{image ? <img src={image} alt={item.name} loading="lazy" className="h-full w-full object-cover"/> : <div className="flex h-full items-center justify-center"><Store className="h-8 w-8 text-slate-500"/></div>}</div>
        <div className="space-y-1 p-2.5"><p className="line-clamp-2 text-xs font-semibold text-white">{item.name}</p><p className="text-sm font-bold text-cyan-100">{kes(item.price_kes)}</p><p className="truncate text-[9px] text-slate-400">{item.category} · {item.product_type==="service"?"Service":item.inventory_quantity+" in stock"}</p></div>
      </button>; })}</div>}
    {selected && <div role="dialog" aria-modal="true" aria-label={selected.name} className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm" onClick={() => !checkoutBusy && setSelected(null)}><div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-violet-300/20 bg-[#101324] p-3 text-white shadow-2xl" onClick={(event) => event.stopPropagation()}>
      <div className="mb-2 flex items-center justify-between"><p className="text-sm font-bold">Product details</p><button type="button" disabled={checkoutBusy} onClick={() => setSelected(null)} aria-label="Close product details" className="rounded-lg p-2 hover:bg-white/10"><X className="h-4 w-4"/></button></div>
      {imageFor(selected) && <img src={imageFor(selected)!} alt={selected.name} className="max-h-64 w-full rounded-xl object-contain bg-black/30"/>}
      <h3 className="mt-3 text-lg font-bold">{selected.name}</h3><p className="mt-1 text-base font-bold text-cyan-200">{kes(selected.price_kes)}</p>
      <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-slate-300">{selected.description || "No description supplied."}</p>
      <p className="mt-3 flex items-center gap-2 text-[10px] text-slate-400"><Tag className="h-3 w-3"/>{selected.category} · {selected.product_type==="service"?"Service":selected.inventory_quantity+" available"}</p>
      {selected.variants?.length > 0 && <label className="mt-3 block text-xs text-slate-300">Choose an option<select value={variant} onChange={(event) => setVariant(event.target.value)} className="mt-1 w-full rounded-lg border border-white/15 bg-[#171b30] px-3 py-2 text-sm text-white"><option value="">Select option</option>{selected.variants.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>}
      <div className="mt-3 flex items-center justify-between"><span className="text-xs text-slate-300">Quantity</span><div className="flex items-center gap-3"><button type="button" disabled={quantity <= 1 || checkoutBusy} onClick={() => setQuantity((v) => Math.max(1,v-1))} className="rounded-lg border border-white/15 p-2"><Minus className="h-3 w-3"/></button><span className="min-w-5 text-center text-sm font-semibold">{quantity}</span><button type="button" disabled={checkoutBusy || (selected.product_type==="physical" && quantity >= selected.inventory_quantity)} onClick={() => setQuantity((v) => v+1)} className="rounded-lg border border-white/15 p-2"><Plus className="h-3 w-3"/></button></div></div>
      <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-3"><span className="text-xs text-slate-400">Order subtotal</span><strong className="text-sm text-cyan-100">{kes(Number(selected.price_kes)*quantity)}</strong></div>
      {checkoutError && <p role="alert" className="mt-3 rounded-lg border border-rose-300/20 bg-rose-300/10 p-2 text-xs text-rose-100">{checkoutError}</p>}
      {cart.length > 0 && cart[0].item.business_id !== selected.business_id && <p className="mt-2 rounded-lg border border-amber-300/20 bg-amber-300/10 p-2 text-[10px] text-amber-100">Your cart contains items from another merchant. Complete or clear that cart before adding here.</p>}
      <button type="button" disabled={checkoutBusy || (selected.product_type==="physical" && selected.inventory_quantity < quantity) || (selected.variants?.length>0 && !variant)} onClick={addToCart} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-500 to-cyan-500 px-4 py-3 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"><ShoppingCart className="h-4 w-4"/>Add to cart</button>
      <p className="mt-2 text-center text-[9px] text-slate-500">Add several products from this merchant, then pay once. Stock is reserved for 20 minutes at checkout.</p>
    </div></div>}
    <CustomerOrderHistory />
  </section>;
}
