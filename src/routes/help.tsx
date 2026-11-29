import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  ArrowLeft, BadgeCheck, Camera, Check, ChevronDown, CircleHelp, Clock3,
  CreditCard, FileText, Filter, LifeBuoy, LockKeyhole, MessageCircle,
  MonitorSmartphone, Paperclip, Plus, Search, Send, ShieldCheck, Smartphone,
  ThumbsDown, ThumbsUp, Video, Wifi, X,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";

type Ticket = {
  id: string;
  subject: string;
  category: string;
  description: string;
  status: string;
  priority: string;
  created_at: string;
  updated_at: string;
};
type TicketMessage = {
  id: string;
  ticket_id: string;
  sender_id: string;
  sender_role: "user" | "admin";
  message: string;
  created_at: string;
};
type Tab = "help" | "tickets" | "new";
type TicketFilter = "all" | "open" | "resolved";

export const Route = createFileRoute("/help")({
  head: () => ({
    meta: [
      { title: "Help & support — NEXORA" },
      { name: "description", content: "Find answers, contact NEXORA support and track your requests." },
      { property: "og:title", content: "Help & support — NEXORA" },
      { property: "og:description", content: "Find answers, contact NEXORA support and track your requests." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Help,
});

const faqs = [
  { title: "Why won’t my microphone or camera work?", body: "Open NEXORA over HTTPS and allow microphone or camera access in your browser or device settings. Close other apps that may be using the camera or microphone, then retry. Some embedded browsers restrict calling and recording; open NEXORA directly in Chrome or Safari.", category: "media", keywords: "camera microphone video call live permission" },
  { title: "Can I send videos and files?", body: "Use the video or paperclip control in Messages to choose a file. Check the preview before sending. Supported file types and size limits are shown in the picker. Only send files you have permission to share.", category: "media", keywords: "video file upload attachment reels" },
  { title: "Are messages and support requests private?", body: "Your support requests are associated with your account and are visible to you and authorized NEXORA support administrators. Keep your sign-in details and verification codes private.", category: "account", keywords: "privacy message support account security" },
  { title: "Where are drafts and saved collections stored?", body: "Drafts and saved content are stored by the NEXORA feature that created them. Some features keep a local copy on this device; sign in and sync when a cloud-sync option is available.", category: "offline", keywords: "draft saved collections offline storage sync" },
  { title: "How do I get help with a wallet or M-Pesa payment?", body: "Check the transaction status in your wallet first. If it is still pending or looks incorrect, create a support request under Wallet & M-Pesa and include the approximate time and transaction reference. Never include your M-Pesa PIN or one-time code.", category: "wallet", keywords: "wallet mpesa payment transaction pending" },
  { title: "How do I manage my account privacy?", body: "Open Settings to review profile visibility, account access and privacy controls. If you cannot access a setting or believe your account is at risk, contact support from this screen.", category: "account", keywords: "privacy blocked account profile settings" },
  { title: "How do Mini-Apps work offline?", body: "Offline availability depends on the Mini-App and whether its content has been saved on this device. Reconnect to sync changes. Avoid clearing app data when you have drafts or changes that have not synced.", category: "offline", keywords: "mini apps offline cache notes sync" },
];

const topics = [
  { id: "wallet", label: "Wallet & M-Pesa", description: "Payments, balances and transactions", icon: CreditCard, color: "text-emerald-400", terms: "wallet mpesa payment transaction" },
  { id: "media", label: "Reels, Live & Media", description: "Camera, uploads and playback", icon: Video, color: "text-fuchsia-400", terms: "reels live media camera video" },
  { id: "account", label: "Account & Privacy", description: "Sign-in, profile and safety", icon: ShieldCheck, color: "text-sky-400", terms: "account privacy security profile" },
  { id: "offline", label: "Mini-Apps & Offline", description: "Tools, drafts and saved data", icon: MonitorSmartphone, color: "text-amber-400", terms: "mini apps offline drafts storage" },
];

const categories = [
  ["technical", "Technical issue"],
  ["account", "Account"],
  ["payments", "Payments"],
  ["safety", "Safety"],
  ["other", "Other"],
];

function statusStyle(status: string) {
  const normalized = status.toLowerCase();
  if (["resolved", "closed"].includes(normalized)) return "bg-emerald-500/10 text-emerald-400 border-emerald-500/20";
  if (["awaiting_reply", "pending_user"].includes(normalized)) return "bg-sky-500/10 text-sky-400 border-sky-500/20";
  return "bg-amber-500/10 text-amber-400 border-amber-500/20";
}
function statusLabel(status: string) {
  const normalized = status.toLowerCase();
  if (["resolved", "closed"].includes(normalized)) return "Resolved";
  if (["awaiting_reply", "pending_user"].includes(normalized)) return "Awaiting reply";
  return "In progress";
}
function ticketCode(id: string) {
  return `NX-${id.replace(/-/g, "").slice(-4).toUpperCase()}`;
}
function relativeDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function Help() {
  const { user } = useSession();
  const [tab, setTab] = useState<Tab>("help");
  const [query, setQuery] = useState("");
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [messages, setMessages] = useState<TicketMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [reply, setReply] = useState("");
  const [subject, setSubject] = useState("");
  const [category, setCategory] = useState("technical");
  const [description, setDescription] = useState("");
  const [attachment, setAttachment] = useState<File | null>(null);
  const [includeDiagnostics, setIncludeDiagnostics] = useState(true);
  const [ticketFilter, setTicketFilter] = useState<TicketFilter>("all");
  const [expandedFaq, setExpandedFaq] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Record<string, "yes" | "no">>({});
  const [faqPrompt, setFaqPrompt] = useState("");
  const [threadOpen, setThreadOpen] = useState(false);
  const [reopenFrom, setReopenFrom] = useState<string | null>(null);

  const openCount = tickets.filter((ticket) => !["resolved", "closed"].includes(ticket.status.toLowerCase())).length;
  const selectedTicket = tickets.find((ticket) => ticket.id === selectedId) ?? null;
  const filteredFaqs = useMemo(() => faqs.filter((faq) =>
    !query || `${faq.title} ${faq.body} ${faq.keywords}`.toLowerCase().includes(query.toLowerCase())
  ), [query]);
  const suggestions = subject.trim().length >= 3
    ? faqs.filter((faq) => `${faq.title} ${faq.keywords}`.toLowerCase().includes(subject.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 4).join(" ")))
      .slice(0, 2)
    : [];

  async function loadTickets() {
    if (!user) return;
    setLoading(true);
    const { data, error } = await (supabase as any)
      .from("support_tickets")
      .select("id, subject, category, description, status, priority, created_at, updated_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });
    setLoading(false);
    if (error) {
      toast.error("Could not load your support requests.");
      return;
    }
    const rows = (data ?? []) as Ticket[];
    setTickets(rows);
    setSelectedId((current) => current && rows.some((ticket) => ticket.id === current) ? current : "");
  }

  useEffect(() => { void loadTickets(); }, [user?.id]);

  useEffect(() => {
    let active = true;
    async function loadMessages() {
      if (!user || !selectedId || !threadOpen) {
        setMessages([]);
        return;
      }
      setMessagesLoading(true);
      const { data, error } = await (supabase as any)
        .from("support_ticket_messages")
        .select("id, ticket_id, sender_id, sender_role, message, created_at")
        .eq("ticket_id", selectedId)
        .order("created_at", { ascending: true });
      if (!active) return;
      setMessagesLoading(false);
      if (error) {
        toast.error("Could not load this conversation.");
        return;
      }
      setMessages((data ?? []) as TicketMessage[]);
    }
    void loadMessages();
    return () => { active = false; };
  }, [user?.id, selectedId, threadOpen]);

  function startRequest(prefill?: string, previousId?: string) {
    setSubject(prefill ?? "");
    setDescription(previousId ? `Follow-up to support request #${ticketCode(previousId)}.\n\n` : "");
    setCategory(previousId ? "technical" : "technical");
    setReopenFrom(previousId ?? null);
    setAttachment(null);
    setTab("new");
  }

  async function submitTicket(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) return;
    if (subject.trim().length < 3 || description.trim().length < 10) {
      toast.error("Add a subject and describe the issue in at least 10 characters.");
      return;
    }
    setSubmitting(true);
    let attachmentPaths: string[] = [];
    if (attachment) {
      const safeName = attachment.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const path = `${user.id}/${crypto.randomUUID()}-${safeName}`;
      const { error: uploadError } = await supabase.storage.from("support-attachments").upload(path, attachment, {
        cacheControl: "3600",
        upsert: false,
        contentType: attachment.type,
      });
      if (uploadError) {
        setSubmitting(false);
        toast.error("Screenshot upload failed. Please try again or submit without it.");
        return;
      }
      attachmentPaths = [path];
    }
    const diagnostics = includeDiagnostics ? {
      app_version: import.meta.env.VITE_APP_VERSION || "web",
      user_agent: navigator.userAgent,
      language: navigator.language,
      platform: navigator.platform,
      online: navigator.onLine,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      captured_at: new Date().toISOString(),
    } : null;
    const requestDescription = reopenFrom
      ? `Follow-up reference: #${ticketCode(reopenFrom)}\n\n${description.trim()}`
      : description.trim();
    const { data, error } = await (supabase as any)
      .from("support_tickets")
      .insert({
        user_id: user.id,
        subject: subject.trim(),
        category,
        description: requestDescription,
        ...(diagnostics ? { diagnostics } : {}),
        ...(attachmentPaths.length ? { attachments: attachmentPaths } : {}),
      })
      .select("id")
      .single();
    setSubmitting(false);
    if (error || !data?.id) {
      toast.error("Your support request could not be submitted. Please try again.");
      return;
    }
    setSubject("");
    setDescription("");
    setAttachment(null);
    setReopenFrom(null);
    toast.success("Support request submitted.");
    await loadTickets();
    setSelectedId(data.id as string);
    setTab("tickets");
    setThreadOpen(true);
  }

  async function sendReply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || !selectedTicket || !reply.trim()) return;
    if (["resolved", "closed"].includes(selectedTicket.status.toLowerCase())) {
      toast.error("This ticket is closed. Submit a follow-up request if you still need help.");
      return;
    }
    setSubmitting(true);
    const { error } = await (supabase as any).from("support_ticket_messages").insert({
      ticket_id: selectedTicket.id,
      sender_id: user.id,
      sender_role: "user",
      message: reply.trim(),
    });
    setSubmitting(false);
    if (error) {
      toast.error("Your reply could not be sent.");
      return;
    }
    setReply("");
    const { data } = await (supabase as any)
      .from("support_ticket_messages")
      .select("id, ticket_id, sender_id, sender_role, message, created_at")
      .eq("ticket_id", selectedTicket.id)
      .order("created_at", { ascending: true });
    if (data) setMessages(data as TicketMessage[]);
    await loadTickets();
    toast.success("Reply sent.");
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-8">
      <PageHeader title="Help & support" subtitle="Find an answer or get help from the NEXORA team." />
      <section className="rounded-2xl border bg-card p-3 sm:p-4">
        <label className="flex items-center gap-3 rounded-xl border bg-background px-3 py-3">
          <Search size={18} className="shrink-0 text-muted-foreground" />
          <input aria-label="Search help articles and guides" value={query} onChange={(event) => { setQuery(event.target.value); setTab("help"); }} placeholder="Search help articles & guides…" className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
          {query && <button type="button" aria-label="Clear search" onClick={() => setQuery("")}><X size={16} /></button>}
        </label>
        <div className="mt-3 grid grid-cols-3 rounded-xl bg-muted p-1" role="tablist" aria-label="Help sections">
          <button type="button" role="tab" aria-selected={tab === "help"} onClick={() => setTab("help")} className={`rounded-lg px-2 py-2 text-xs font-semibold sm:text-sm ${tab === "help" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"}`}>Help Center</button>
          <button type="button" role="tab" aria-selected={tab === "tickets"} onClick={() => setTab("tickets")} className={`rounded-lg px-2 py-2 text-xs font-semibold sm:text-sm ${tab === "tickets" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"}`}>My Tickets{openCount > 0 ? ` (${openCount})` : ""}</button>
          <button type="button" role="tab" aria-selected={tab === "new"} onClick={() => startRequest()} className={`rounded-lg px-2 py-2 text-xs font-semibold sm:text-sm ${tab === "new" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"}`}>New Request</button>
        </div>
      </section>

      {tab === "help" && (
        <section className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            {topics.map(({ id, label, description: detail, icon: Icon, color, terms }) => (
              <button key={id} type="button" onClick={() => { setQuery(terms); setTab("help"); }} className="rounded-2xl border bg-card p-3 text-left transition hover:border-primary/50 hover:bg-muted/30 sm:p-4">
                <span className={`mb-2 inline-flex rounded-xl bg-muted p-2 ${color}`}><Icon size={19} /></span>
                <span className="block text-sm font-semibold">{label}</span>
                <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{detail}</span>
              </button>
            ))}
          </div>
          <div className="rounded-2xl border bg-card p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div><h2 className="font-semibold">Popular answers</h2><p className="text-xs text-muted-foreground">Quick solutions from the help center</p></div>
              <CircleHelp size={19} className="text-primary" />
            </div>
            <div className="divide-y">
              {filteredFaqs.map((faq) => (
                <div key={faq.title} className="py-3">
                  <button type="button" aria-expanded={expandedFaq === faq.title} onClick={() => setExpandedFaq((current) => current === faq.title ? null : faq.title)} className="flex w-full items-center justify-between gap-3 text-left">
                    <span className={`text-sm ${expandedFaq === faq.title ? "font-bold text-foreground" : "font-semibold"}`}>{faq.title}</span>
                    <ChevronDown size={17} className={`shrink-0 text-muted-foreground transition-transform duration-200 ${expandedFaq === faq.title ? "rotate-180" : ""}`} />
                  </button>
                  {expandedFaq === faq.title && (
                    <div className="pt-3">
                      <p className="text-sm leading-relaxed text-muted-foreground">{faq.body}</p>
                      <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-3">
                        <span className="mr-1 text-xs text-muted-foreground">Was this helpful?</span>
                        <button type="button" onClick={() => setFeedback((current) => ({ ...current, [faq.title]: "yes" }))} className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs ${feedback[faq.title] === "yes" ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400" : "hover:bg-muted"}`}><ThumbsUp size={13} /> Yes</button>
                        <button type="button" onClick={() => { setFeedback((current) => ({ ...current, [faq.title]: "no" })); startRequest(faq.title); }} className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs ${feedback[faq.title] === "no" ? "border-primary/40 bg-primary/10 text-primary" : "hover:bg-muted"}`}><ThumbsDown size={13} /> Still need help</button>
                        {feedback[faq.title] === "yes" && <span className="text-xs text-emerald-400">Thanks for your feedback.</span>}
                      </div>
                    </div>
                  )}
                </div>
              ))}
              {!filteredFaqs.length && <p className="py-5 text-sm text-muted-foreground">No help articles match your search.</p>}
            </div>
          </div>
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-primary/20 bg-primary/5 p-4">
            <div><p className="font-semibold text-sm">Still need a hand?</p><p className="text-xs text-muted-foreground">Send our support team a message.</p></div>
            <Button size="sm" onClick={() => startRequest()}><MessageCircle size={15} className="mr-2" /> Contact us</Button>
          </div>
        </section>
      )}

      {tab === "tickets" && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="font-semibold">Your support requests</h2><p className="text-xs text-muted-foreground">Choose a request to open its conversation.</p></div>
            <Button type="button" variant="outline" size="sm" onClick={() => void loadTickets()} disabled={loading}><Clock3 size={14} className={loading ? "mr-2 animate-spin" : "mr-2"} /> Refresh</Button>
          </div>
          <div className="flex gap-2" aria-label="Filter tickets">
            {(["all", "open", "resolved"] as TicketFilter[]).map((value) => <button key={value} type="button" onClick={() => setTicketFilter(value)} className={`rounded-full border px-3 py-1.5 text-xs font-medium capitalize ${ticketFilter === value ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted"}`}>{value === "all" ? "All" : value === "open" ? "Open" : "Resolved"}</button>)}
          </div>
          {!user ? <div className="rounded-2xl border border-dashed p-6 text-center"><p className="text-sm text-muted-foreground">Sign in to view your support requests and replies.</p><Button asChild className="mt-3"><Link to="/auth">Sign in</Link></Button></div> :
            loading ? <p className="py-8 text-center text-sm text-muted-foreground">Loading your requests…</p> :
            tickets.filter((ticket) => ticketFilter === "all" || (ticketFilter === "resolved" ? ["resolved", "closed"].includes(ticket.status.toLowerCase()) : !["resolved", "closed"].includes(ticket.status.toLowerCase()))).length === 0 ?
              <div className="rounded-2xl border border-dashed p-7 text-center"><MessageCircle className="mx-auto mb-2 text-muted-foreground" /><p className="font-medium">No support requests yet</p><p className="mt-1 text-sm text-muted-foreground">Your submitted requests and replies will appear here.</p><Button className="mt-4" onClick={() => startRequest()}><Plus size={15} className="mr-2" /> New request</Button></div> :
              <div className="space-y-2">{tickets.filter((ticket) => ticketFilter === "all" || (ticketFilter === "resolved" ? ["resolved", "closed"].includes(ticket.status.toLowerCase()) : !["resolved", "closed"].includes(ticket.status.toLowerCase()))).map((ticket) => (
                <button key={ticket.id} type="button" onClick={() => { setSelectedId(ticket.id); setThreadOpen(true); }} className="w-full rounded-xl border bg-card p-3 text-left transition hover:border-primary/50 hover:bg-muted/20">
                  <span className="flex items-center justify-between gap-3"><span className="min-w-0 truncate text-sm font-semibold">{ticket.subject}</span><span className={`shrink-0 rounded-full border px-2 py-1 text-[10px] font-semibold ${statusStyle(ticket.status)}`}>{statusLabel(ticket.status)}</span></span>
                  <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground"><span className="rounded-md bg-muted px-1.5 py-0.5 capitalize">{ticket.category}</span><span>#{ticketCode(ticket.id)}</span><span>· {relativeDate(ticket.created_at)}</span></span>
                </button>
              ))}</div>
          }
        </section>
      )}

      {tab === "new" && (
        <section className="rounded-2xl border bg-card p-4 sm:p-6">
          <div className="mb-4 flex items-center gap-3"><span className="rounded-xl bg-primary/10 p-2 text-primary"><LifeBuoy size={20} /></span><div><h2 className="font-semibold">Contact NEXORA support</h2><p className="text-xs text-muted-foreground">Share the details and we’ll follow up in your account.</p></div></div>
          {!user ? <div className="rounded-xl border border-dashed p-4"><p className="text-sm text-muted-foreground">Sign in to submit a support request and track replies.</p><Button asChild className="mt-3"><Link to="/auth">Sign in</Link></Button></div> :
            <form onSubmit={submitTicket} className="space-y-4">
              {reopenFrom && <p className="rounded-lg border border-primary/20 bg-primary/5 p-3 text-xs text-muted-foreground">Follow-up linked to previous request <strong>#{ticketCode(reopenFrom)}</strong>.</p>}
              <label className="block text-sm font-medium">Subject<input value={subject} onChange={(event) => setSubject(event.target.value)} minLength={3} maxLength={160} required placeholder="Briefly describe the issue" className="mt-1.5 w-full rounded-lg border bg-background px-3 py-2.5 text-sm" /></label>
              {suggestions.length > 0 && <div className="flex flex-wrap items-center gap-2"><span className="text-[11px] text-muted-foreground">Related guides:</span>{suggestions.map((faq) => <button key={faq.title} type="button" onClick={() => { setExpandedFaq(faq.title); setQuery(faq.title); setTab("help"); }} className="rounded-full border border-primary/20 bg-primary/5 px-2.5 py-1 text-[11px] text-primary">{faq.title}</button>)}</div>}
              <label className="block text-sm font-medium">Category<select value={category} onChange={(event) => setCategory(event.target.value)} className="mt-1.5 w-full rounded-lg border bg-background px-3 py-2.5 text-sm">{categories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
              <label className="block text-sm font-medium">Describe your issue<textarea value={description} onChange={(event) => setDescription(event.target.value)} minLength={10} maxLength={5000} required rows={5} placeholder="Tell us what happened, what you expected, and the steps to reproduce it…" className="mt-1.5 w-full resize-y rounded-lg border bg-background px-3 py-2.5 text-sm" /></label>
              <div className="rounded-xl border border-dashed p-3">
                <label className="flex cursor-pointer items-center gap-3"><span className="rounded-lg bg-muted p-2 text-muted-foreground"><Paperclip size={18} /></span><span className="min-w-0 flex-1"><span className="block text-sm font-semibold">Attach screenshot</span><span className="block text-xs text-muted-foreground">Optional image · PNG, JPG or WebP · up to 8 MB</span></span><span className="rounded-lg border px-3 py-2 text-xs font-semibold">Browse</span><input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(event) => { const file = event.target.files?.[0] ?? null; if (file && (file.size > 8 * 1024 * 1024 || !["image/png", "image/jpeg", "image/webp"].includes(file.type))) { toast.error("Choose a PNG, JPG or WebP image under 8 MB."); event.currentTarget.value = ""; return; } setAttachment(file); }} /></label>
                {attachment && <div className="mt-3 flex items-center justify-between gap-2 rounded-lg bg-muted/50 px-3 py-2 text-xs"><span className="truncate">{attachment.name}</span><button type="button" aria-label="Remove attachment" onClick={() => setAttachment(null)}><X size={15} /></button></div>}
              </div>
              <label className="flex items-start gap-3 rounded-xl border p-3"><input type="checkbox" checked={includeDiagnostics} onChange={(event) => setIncludeDiagnostics(event.target.checked)} className="mt-0.5 size-4 accent-primary" /><span><span className="block text-sm font-semibold">Include device & app diagnostics</span><span className="mt-0.5 block text-xs text-muted-foreground">App version, browser, language, screen size and network status. No passwords or message contents.</span></span></label>
              <p className="flex items-start gap-2 text-xs text-muted-foreground"><LockKeyhole size={15} className="mt-0.5 shrink-0 text-amber-400" /><span>Never share passwords, OTPs, or M-Pesa PINs. Support will never ask you for them.</span></p>
              <Button type="submit" disabled={submitting} className="w-full sm:w-auto">{submitting ? "Submitting…" : "Submit support request"}<Send size={15} className="ml-2" /></Button>
            </form>
          }
        </section>
      )}

      {threadOpen && selectedTicket && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/65 p-0 sm:items-center sm:p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setThreadOpen(false); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="ticket-thread-title" className="flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border bg-background shadow-2xl sm:rounded-2xl">
            <header className="flex items-center justify-between gap-3 border-b p-4"><div className="min-w-0"><h2 id="ticket-thread-title" className="truncate font-semibold">{selectedTicket.subject}</h2><p className="mt-1 text-xs text-muted-foreground">#{ticketCode(selectedTicket.id)} · <span className="capitalize">{statusLabel(selectedTicket.status)}</span></p></div><button type="button" aria-label="Close conversation" onClick={() => setThreadOpen(false)} className="rounded-lg p-2 hover:bg-muted"><X size={18} /></button></header>
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              <div className="mr-8 rounded-2xl rounded-tl-sm bg-muted p-3 text-sm"><p className="mb-1 text-[11px] font-semibold text-muted-foreground">YOUR REQUEST</p><p className="whitespace-pre-wrap">{selectedTicket.description}</p></div>
              {messagesLoading ? <p className="py-5 text-center text-sm text-muted-foreground">Loading conversation…</p> : messages.map((message) => (
                <div key={message.id} className={`max-w-[88%] rounded-2xl p-3 text-sm ${message.sender_role === "admin" ? "mr-auto rounded-tl-sm bg-slate-800 text-slate-100" : "ml-auto rounded-tr-sm bg-primary text-primary-foreground"}`}>
                  <div className="mb-1 flex items-center justify-between gap-3 text-[10px] opacity-75"><span className="inline-flex items-center gap-1 font-semibold">{message.sender_role === "admin" ? <><BadgeCheck size={12} /> NEXORA Support · Verified</> : "You"}</span><span>{new Date(message.created_at).toLocaleString()}</span></div>
                  <p className="whitespace-pre-wrap">{message.message}</p>
                </div>
              ))}
              {!messagesLoading && messages.length === 0 && <p className="text-center text-xs text-muted-foreground">No replies yet. Our support team will respond here.</p>}
            </div>
            <footer className="border-t p-4">
              {["resolved", "closed"].includes(selectedTicket.status.toLowerCase()) ? <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-muted-foreground">This request is closed. Need more help?</p><Button size="sm" onClick={() => { setThreadOpen(false); startRequest(`Follow-up: ${selectedTicket.subject}`, selectedTicket.id); }}><MessageCircle size={14} className="mr-2" /> Follow up</Button></div> :
                <form onSubmit={sendReply} className="flex items-end gap-2"><textarea aria-label="Write a reply" value={reply} onChange={(event) => setReply(event.target.value)} rows={2} maxLength={5000} required placeholder="Write a reply…" className="min-w-0 flex-1 resize-y rounded-xl border bg-background px-3 py-2 text-sm" /><Button type="submit" size="icon" disabled={submitting || !reply.trim()} aria-label="Send reply"><Send size={16} /></Button></form>}
            </footer>
          </section>
        </div>
      )}
      <div className="flex items-center justify-center gap-2 pt-2 text-[11px] text-muted-foreground"><span className="size-2 rounded-full bg-emerald-500" /> NEXORA support is here to help</div>
    </div>
  );
}
