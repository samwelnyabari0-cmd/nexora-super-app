import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { Archive, ImagePlus, Loader2, PackagePlus, Pencil, RefreshCw, Store, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";

type Product = {
  id: string;
  business_id: string;
  name: string;
  description: string;
  category: string;
  sku: string | null;
  product_type: "physical" | "service";
  price_kes: number;
  compare_at_price_kes: number | null;
  inventory_quantity: number;
  image_url: string | null;
  image_path: string | null;
  variants: string[];
  status: "draft" | "active" | "archived";
  created_at: string;
};

const emptyForm = {
  name: "",
  description: "",
  category: "General",
  sku: "",
  product_type: "physical" as "physical" | "service",
  price_kes: "",
  compare_at_price_kes: "",
  inventory_quantity: "1",
  variants: "",
  status: "draft" as "draft" | "active",
  image_url: "",
};

function productImage(product: Product) {
  if (product.image_url) return product.image_url;
  if (product.image_path) return supabase.storage.from("merchant-products").getPublicUrl(product.image_path).data.publicUrl;
  return null;
}

export function MerchantProductCatalog() {
  const { user, ready } = useSession();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);

  useEffect(() => {
    if (!imageFile) { setImagePreview(null); return; }
    const url = URL.createObjectURL(imageFile);
    setImagePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [imageFile]);

  async function loadProducts() {
    if (!user) { setProducts([]); setLoading(false); return; }
    setLoading(true);
    const { data, error } = await (supabase as any)
      .from("merchant_products")
      .select("*")
      .eq("business_id", user.id)
      .order("updated_at", { ascending: false });
    if (error) {
      toast.error("Could not load your product catalogue.");
      setProducts([]);
    } else {
      setProducts((data ?? []) as Product[]);
    }
    setLoading(false);
  }

  useEffect(() => {
    if (ready) void loadProducts();
    // loadProducts is intentionally invoked when the authenticated identity becomes ready.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, user?.id]);

  function startNew() {
    setEditingId(null);
    setForm(emptyForm);
    setImageFile(null);
    setFormOpen(true);
  }

  function startEdit(product: Product) {
    setEditingId(product.id);
    setForm({
      name: product.name,
      description: product.description ?? "",
      category: product.category,
      sku: product.sku ?? "",
      product_type: product.product_type,
      price_kes: String(product.price_kes),
      compare_at_price_kes: product.compare_at_price_kes == null ? "" : String(product.compare_at_price_kes),
      inventory_quantity: String(product.inventory_quantity),
      variants: (product.variants ?? []).join(", "),
      status: product.status === "active" ? "active" : "draft",
      image_url: product.image_url ?? "",
    });
    setImageFile(null);
    setFormOpen(true);
  }

  async function saveProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) { toast.error("Sign in to manage your products."); return; }
    const price = Number(form.price_kes);
    const compareAt = form.compare_at_price_kes ? Number(form.compare_at_price_kes) : null;
    const stock = Number(form.inventory_quantity);
    if (!Number.isFinite(price) || price <= 0 || !Number.isInteger(stock) || stock < 0) {
      toast.error("Enter a valid price and non-negative whole-number stock quantity.");
      return;
    }
    if (compareAt !== null && (!Number.isFinite(compareAt) || compareAt <= price)) {
      toast.error("The previous price must be higher than the current price.");
      return;
    }
    if (imageFile && (!["image/jpeg", "image/png", "image/webp"].includes(imageFile.type) || imageFile.size > 5 * 1024 * 1024)) {
      toast.error("Use a JPG, PNG or WebP image up to 5 MB.");
      return;
    }

    setSaving(true);
    let uploadedPath: string | null = null;
    try {
      let imagePath: string | null = null;
      if (imageFile) {
        const extension = imageFile.type === "image/png" ? "png" : imageFile.type === "image/webp" ? "webp" : "jpg";
        imagePath = `${user.id}/${crypto.randomUUID()}.${extension}`;
        const { error: uploadError } = await supabase.storage.from("merchant-products").upload(imagePath, imageFile, {
          contentType: imageFile.type,
          cacheControl: "31536000",
          upsert: false,
        });
        if (uploadError) throw uploadError;
        uploadedPath = imagePath;
      }

      const payload = {
        business_id: user.id,
        name: form.name.trim(),
        description: form.description.trim(),
        category: form.category.trim() || "General",
        sku: form.sku.trim() || null,
        product_type: form.product_type,
        price_kes: price,
        compare_at_price_kes: compareAt,
        inventory_quantity: stock,
        image_path: imagePath ?? (editingId ? products.find((item) => item.id === editingId)?.image_path ?? null : null),
        image_url: imageFile ? null : form.image_url.trim() || null,
        variants: form.variants.split(",").map((item) => item.trim()).filter(Boolean).slice(0, 20),
        status: form.status,
        updated_at: new Date().toISOString(),
      };

      const query = (supabase as any).from("merchant_products");
      const result = editingId
        ? await query.update(payload).eq("id", editingId).eq("business_id", user.id).select("id").maybeSingle()
        : await query.insert(payload).select("id").single();
      if (result.error) throw result.error;
      if (!result.data) throw new Error("The product was not saved. Confirm your merchant payout account is verified.");
      const oldPath = editingId ? products.find((item) => item.id === editingId)?.image_path : null;
      if (oldPath && imagePath && oldPath !== imagePath) {
        await supabase.storage.from("merchant-products").remove([oldPath]);
      }
      toast.success(editingId ? "Product updated." : "Product added to your catalogue.");
      setFormOpen(false);
      setForm(emptyForm);
      setEditingId(null);
      setImageFile(null);
      await loadProducts();
    } catch (error) {
      if (uploadedPath) await supabase.storage.from("merchant-products").remove([uploadedPath]);
      const message = error instanceof Error ? error.message : "Could not save this product.";
      toast.error(message.includes("row-level security") ? "Connect and verify merchant payouts before publishing products." : message);
    } finally {
      setSaving(false);
    }
  }

  async function archiveProduct(product: Product) {
    const nextStatus = product.status === "archived" ? "draft" : "archived";
    const { error } = await (supabase as any).from("merchant_products")
      .update({ status: nextStatus, updated_at: new Date().toISOString() })
      .eq("id", product.id).eq("business_id", user?.id);
    if (error) { toast.error("Could not update this product."); return; }
    toast.success(nextStatus === "archived" ? "Product archived." : "Product restored as a draft.");
    await loadProducts();
  }

  const activeCount = useMemo(() => products.filter((item) => item.status === "active").length, [products]);
  const draftCount = products.filter((item) => item.status === "draft").length;

  return (
    <section className="rounded-xl border border-white/10 bg-black/20 p-3" aria-label="Merchant product catalogue">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="rounded-lg bg-cyan-300/10 p-2"><Store className="h-4 w-4 text-cyan-200" /></span>
          <div><h3 className="text-sm font-semibold text-white">Product catalogue</h3><p className="text-[11px] text-slate-400">Manage products, pricing and stock.</p></div>
        </div>
        <Button size="sm" onClick={startNew} disabled={!user}><PackagePlus className="mr-1.5 h-3.5 w-3.5" /> Add product</Button>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        <div className="rounded-lg border border-white/10 bg-white/[0.035] p-2"><p className="text-lg font-semibold text-white">{products.length}</p><p className="text-[10px] text-slate-400">Total items</p></div>
        <div className="rounded-lg border border-white/10 bg-white/[0.035] p-2"><p className="text-lg font-semibold text-emerald-200">{activeCount}</p><p className="text-[10px] text-slate-400">Live listings</p></div>
        <div className="rounded-lg border border-white/10 bg-white/[0.035] p-2"><p className="text-lg font-semibold text-amber-200">{draftCount}</p><p className="text-[10px] text-slate-400">Drafts</p></div>
      </div>

      {formOpen && (
        <form onSubmit={saveProduct} className="mt-3 space-y-3 rounded-xl border border-violet-300/20 bg-violet-300/[0.045] p-3">
          <div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold text-white">{editingId ? "Edit product" : "Add a product"}</p><button type="button" onClick={() => setFormOpen(false)} aria-label="Close product form" className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10"><X className="h-4 w-4" /></button></div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Input required minLength={2} maxLength={120} placeholder="Product name" value={form.name} onChange={(e) => setForm((v) => ({ ...v, name: e.target.value }))} />
            <Input required placeholder="Category (e.g. Fashion)" value={form.category} onChange={(e) => setForm((v) => ({ ...v, category: e.target.value }))} />
            <Input required type="number" min="0.01" step="0.01" placeholder="Price (KES)" value={form.price_kes} onChange={(e) => setForm((v) => ({ ...v, price_kes: e.target.value }))} />
            <Input type="number" min="0" step="0.01" placeholder="Previous price (optional)" value={form.compare_at_price_kes} onChange={(e) => setForm((v) => ({ ...v, compare_at_price_kes: e.target.value }))} />
            <Input placeholder="SKU (optional)" maxLength={80} value={form.sku} onChange={(e) => setForm((v) => ({ ...v, sku: e.target.value }))} />
            <Input required type="number" min="0" step="1" placeholder="Stock quantity" value={form.inventory_quantity} onChange={(e) => setForm((v) => ({ ...v, inventory_quantity: e.target.value }))} />
            <select aria-label="Product type" className="h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground" value={form.product_type} onChange={(e) => setForm((v) => ({ ...v, product_type: e.target.value as "physical" | "service" }))}><option value="physical">Physical product</option><option value="service">Service</option></select>
            <select aria-label="Listing visibility" className="h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground" value={form.status} onChange={(e) => setForm((v) => ({ ...v, status: e.target.value as "draft" | "active" }))}><option value="draft">Save as draft</option><option value="active">Publish listing</option></select>
          </div>
          <Textarea rows={3} maxLength={2000} placeholder="Describe this product or service…" value={form.description} onChange={(e) => setForm((v) => ({ ...v, description: e.target.value }))} />
          <Input placeholder="Variant options, separated by commas (e.g. Small, Medium, Large)" value={form.variants} onChange={(e) => setForm((v) => ({ ...v, variants: e.target.value }))} />
          <Input placeholder="Optional product image URL (https://…)" type="url" value={form.image_url} onChange={(e) => setForm((v) => ({ ...v, image_url: e.target.value }))} />
          <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-dashed border-white/15 bg-white/[0.025] p-3 text-xs text-slate-300 hover:bg-white/[0.05]">
            {imagePreview ? <img src={imagePreview} alt="Selected product preview" className="h-14 w-14 rounded-lg object-cover" /> : <span className="rounded-lg bg-cyan-300/10 p-3"><ImagePlus className="h-5 w-5 text-cyan-200" /></span>}
            <span className="min-w-0 flex-1"><strong className="block text-white">Upload product photo</strong><span>JPG, PNG or WebP · maximum 5 MB</span></span>
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => setImageFile(e.target.files?.[0] ?? null)} />
          </label>
          <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setFormOpen(false)}>Cancel</Button><Button type="submit" disabled={saving}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{saving ? "Saving…" : editingId ? "Save changes" : "Save product"}</Button></div>
        </form>
      )}

      {loading ? <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-400"><Loader2 className="h-4 w-4 animate-spin" /> Loading catalogue…</div>
        : !user ? <p className="py-6 text-center text-xs text-slate-400">Sign in to manage your merchant catalogue.</p>
        : products.length === 0 ? <div className="py-7 text-center"><PackagePlus className="mx-auto h-7 w-7 text-slate-500" /><p className="mt-2 text-sm font-medium text-white">Your storefront starts here</p><p className="mt-1 text-xs text-slate-400">Add your first product or service. Publish it when the details are ready.</p></div>
        : <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {products.map((product) => {
            const image = productImage(product);
            return <article key={product.id} className="flex min-w-0 gap-3 rounded-xl border border-white/10 bg-white/[0.025] p-2.5">
              <div className="h-20 w-20 shrink-0 overflow-hidden rounded-lg bg-gradient-to-br from-violet-500/20 to-cyan-500/10">{image ? <img src={image} alt={product.name} loading="lazy" className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center"><Store className="h-6 w-6 text-slate-500" /></div>}</div>
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2"><p className="line-clamp-2 text-sm font-semibold text-white">{product.name}</p><span className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] font-medium ${product.status === "active" ? "bg-emerald-400/10 text-emerald-200" : product.status === "archived" ? "bg-slate-400/10 text-slate-300" : "bg-amber-400/10 text-amber-200"}`}>{product.status}</span></div>
                <p className="mt-1 text-sm font-semibold text-cyan-100">KES {Number(product.price_kes).toLocaleString("en-KE", { minimumFractionDigits: 2 })}</p>
                <p className="mt-1 text-[10px] text-slate-400">{product.product_type === "service" ? "Service" : `Stock: ${product.inventory_quantity}`} · {product.category}</p>
                <div className="mt-2 flex gap-1.5"><Button size="sm" variant="outline" className="h-7 px-2 text-[10px]" onClick={() => startEdit(product)}><Pencil className="mr-1 h-3 w-3" /> Edit</Button><Button size="sm" variant="ghost" className="h-7 px-2 text-[10px]" onClick={() => void archiveProduct(product)}><Archive className="mr-1 h-3 w-3" />{product.status === "archived" ? "Restore" : "Archive"}</Button></div>
              </div>
            </article>;
          })}
        </div>}
      <div className="mt-3 flex items-start gap-2 border-t border-white/10 pt-2 text-[10px] leading-relaxed text-slate-400"><RefreshCw className="mt-0.5 h-3 w-3 shrink-0" /> Product listings are saved in your merchant catalogue. Customer checkout, variant-specific stock reservation and order fulfilment are being built as a separate verified payment phase.</div>
    </section>
  );
}
