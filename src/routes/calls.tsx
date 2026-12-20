import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CallInvite } from "@/components/nexora/CallSession";
import { Phone, PhoneOff, Video, Copy, Search, ShieldCheck, BellRing, Users, Mic, Clock3, ContactRound, Link2, Radio, RotateCw, ArrowLeft, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";
import { Panel, Avatar } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { disablePushNotifications, enablePushNotifications, hasPushSubscription } from "@/lib/push";


export const Route = createFileRoute("/calls")({
  validateSearch: (s: Record<string, unknown>) => ({
    invite: typeof s.invite === "string" ? s.invite.slice(0, 64) : undefined,
    arenaAudio: s.arenaAudio === true || s.arenaAudio === "true",
  }),
  head: () => ({
    meta: [
      { title: "Calls — NEXORA" },
      {
        name: "description",
        content:
          "Private 1:1 voice and video calls with your accepted NEXORA contacts, plus Jitsi group rooms.",
      },
      { property: "og:title", content: "Calls — NEXORA" },
      {
        property: "og:description",
        content: "Consent-first voice and video calls between contacts.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: CallsPage,
});

type Person = { id: string; display_name: string | null; handle: string | null };
type Contact = { id: string; requester: string; addressee: string; status: string; blocked_by?: string | null };
type Invite = CallInvite;
type HistoryCall = { id: string; caller: string; callee: string; kind: "audio" | "video"; status: string; created_at: string; end_reason?: string | null };

const label = (p?: Person) => p?.display_name || (p?.handle ? `@${p.handle}` : "NEXORA user");


export function CallsPage() {
  const { user, ready } = useSession();
  const { invite } = Route.useSearch();

  if (!ready) {
    return <p className="p-6 text-sm text-muted-foreground">Loading…</p>;
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-[#040406] text-white">
      <header className="z-20 flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.06] bg-[#0b0816]/95 px-3.5 py-3 backdrop-blur-xl">
        <Link to="/hub" className="inline-flex min-w-0 max-w-[152px] items-center gap-1.5 truncate text-sm font-bold text-white"><ArrowLeft className="h-4 w-4 shrink-0" /><span className="truncate">Tools &amp; Services</span></Link>
        <div className="flex shrink-0 items-center gap-1.5"><span className="inline-flex h-[30px] items-center gap-1.5 rounded-full border border-emerald-300/40 bg-emerald-400/10 px-2.5 text-xs font-bold text-emerald-300"><span className="h-1.5 w-1.5 rounded-full bg-current" />Online</span><span className="inline-flex h-[30px] items-center gap-1.5 rounded-full border border-rose-400/50 bg-rose-500/20 px-2.5 text-xs font-bold text-rose-200"><span className="h-1.5 w-1.5 rounded-full bg-current" />LIVE</span></div>
        <Link to="/notifications" aria-label="Notifications" className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-xl text-white hover:bg-white/5"><BellRing className="h-[18px] w-[18px]" /></Link>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain [scrollbar-color:rgba(139,92,246,.5)_transparent] [scrollbar-width:thin]">
        <div className="mx-auto w-full max-w-[430px] space-y-3.5 px-3.5 pb-24 pt-4">
          <div className="flex items-start justify-between gap-2.5"><div className="min-w-0"><h1 className="text-[22px] font-extrabold leading-tight tracking-tight">NEXORA Calls</h1><p className="mt-1 text-[13px] text-[#a6a3c4]">Private voice &amp; video · One tap away</p></div><button type="button" onClick={() => toast.info("To test incoming calls, ask an accepted NEXORA contact to call you.")} className="h-9 shrink-0 rounded-xl border border-violet-300/35 bg-[#271e44]/90 px-3.5 text-xs font-bold text-violet-50">Test Incoming</button></div>
          <div className="-mx-3.5 flex items-center gap-2.5 overflow-x-auto overflow-y-hidden px-3.5 py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <button type="button" onClick={() => window.dispatchEvent(new CustomEvent("nexora:calls-tab", { detail: "contacts" }))} className="inline-flex h-11 shrink-0 items-center gap-2 rounded-full border border-emerald-300/50 bg-emerald-500/10 px-[18px] text-sm font-bold text-emerald-200"><Phone className="h-4 w-4" />Voice Call</button>
            <button type="button" onClick={() => window.dispatchEvent(new CustomEvent("nexora:calls-tab", { detail: "contacts" }))} className="inline-flex h-11 shrink-0 items-center gap-2 rounded-full border border-teal-300/45 bg-cyan-700/20 px-[18px] text-sm font-bold text-teal-200"><Video className="h-4 w-4" />Video Call</button>
            <button type="button" onClick={() => window.dispatchEvent(new CustomEvent("nexora:calls-tab", { detail: "rooms" }))} className="inline-flex h-11 shrink-0 items-center gap-2 rounded-full border border-violet-400/70 bg-purple-900/35 px-[18px] text-sm font-bold text-violet-100"><Users className="h-4 w-4" />Group Room (Jitsi)</button>
            <button type="button" onClick={() => document.getElementById("call-device-test")?.scrollIntoView({ behavior: "smooth", block: "center" })} className="inline-flex h-11 shrink-0 items-center gap-2 rounded-full border border-violet-300/25 bg-[#1e1834]/90 px-[18px] text-sm font-bold text-violet-100"><Mic className="h-4 w-4" />Mic/Cam Test</button>
          </div>
          {user ? <SignedInCalls userId={user.id} inviteCode={invite} /> : <Panel className="mb-4 border border-violet-300/20 bg-[#120d22] p-4"><p className="text-sm text-slate-200">Sign in to call your contacts. Calls only work between accounts that have accepted each other.</p><Button asChild className="mt-3"><Link to="/auth">Sign in to make calls</Link></Button></Panel>}
          <section className="rounded-2xl border border-cyan-400/30 bg-[#120d22] p-4"><p className="font-semibold">Free</p><p className="mt-2 text-xs text-[#a6a3c4]">Direct audio calls, video calls, contacts and group rooms.</p><p className="mt-3 text-[11px] font-semibold text-emerald-300">Calling included</p></section>
        </div>
      </main>
    </div>
  );
}

function CallNotificationSettings({ userId }: { userId: string }) {
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [supported, setSupported] = useState(true);

  useEffect(() => {
    let alive = true;
    const supportedHere = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    setSupported(supportedHere);
    if (!supportedHere) return;
    void hasPushSubscription().then((value) => { if (alive) setEnabled(value); });
    return () => { alive = false; };
  }, []);

  const toggle = async () => {
    setBusy(true);
    try {
      if (enabled) {
        await disablePushNotifications(userId);
        setEnabled(false);
        toast.success("Call notifications turned off.");
      } else {
        await enablePushNotifications(userId);
        setEnabled(true);
        toast.success("Call notifications enabled on this device.");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update call notifications.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel className="border-primary/20">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="rounded-xl bg-primary/10 p-2 text-primary"><BellRing className="h-5 w-5" /></span>
          <div>
            <h2 className="font-display font-semibold">Incoming call alerts</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Get call alerts when NEXORA is in the background or closed. Allow notifications for this browser on your phone.
            </p>
            {!supported && <p className="mt-1 text-xs text-destructive">This browser does not support background push notifications.</p>}
          </div>
        </div>
        <Button className="shrink-0" variant={enabled ? "outline" : "default"} disabled={busy || !supported} onClick={() => void toggle()}>
          <BellRing className="mr-2 h-4 w-4" />
          {busy ? "Updating…" : enabled ? "Turn alerts off" : "Enable call alerts"}
        </Button>
      </div>
    </Panel>
  );
}

function SignedInCalls({ userId, inviteCode }: { userId: string; inviteCode?: string }) {
  const [me, setMe] = useState<{ invite_code: string | null; discoverable: boolean } | null>(null);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [names, setNames] = useState<Record<string, Person>>({});
  const [invites, setInvites] = useState<Invite[]>([]);
  const [recentCalls, setRecentCalls] = useState<HistoryCall[]>([]);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Person[]>([]);
  const [code, setCode] = useState(inviteCode ?? "");
  const [activeTab, setActiveTab] = useState<"recents" | "contacts" | "invite" | "rooms">("recents");
  const [historyFilter, setHistoryFilter] = useState<"all" | "missed" | "audio" | "video">("all");

  const load = useCallback(async () => {
    const { error: expiryError } = await (supabase as any).rpc("expire_call_invites");
    if (expiryError) console.warn("NEXORA call expiry check failed:", expiryError);
    const [{ data: p }, { data: c }, { data: i }, { data: h }] = await Promise.all([
      supabase.from("profiles").select("invite_code, discoverable").eq("id", userId).maybeSingle(),
      supabase.from("contacts").select("id, requester, addressee, status, blocked_by"),
      supabase
        .from("call_invites")
        .select("id, caller, callee, kind, status, callee_peer_id, created_at, ring_expires_at")
        .or(`caller.eq.${userId},callee.eq.${userId}`)
        .in("status", ["ringing", "accepted"])
        .order("created_at", { ascending: false })
        .limit(10),
      supabase
        .from("call_invites")
        .select("id, caller, callee, kind, status, created_at, end_reason")
        .or(`caller.eq.${userId},callee.eq.${userId}`)
        .order("created_at", { ascending: false })
        .limit(20),
    ]);
    setMe(p ?? null);
    setContacts(c ?? []);
    setInvites((i ?? []) as Invite[]);
    setRecentCalls((h ?? []) as HistoryCall[]);
    const ids = new Set<string>();
    (c ?? []).forEach((x) => ids.add(x.requester === userId ? x.addressee : x.requester));
    (i ?? []).forEach((x) => ids.add(x.caller === userId ? x.callee : x.caller));
    (h ?? []).forEach((x) => ids.add(x.caller === userId ? x.callee : x.caller));
    if (ids.size) {
      const { data: n } = await supabase.rpc("contact_names", { ids: [...ids] });
      setNames(Object.fromEntries((n ?? []).map((x: Person) => [x.id, x])));
    }
  }, [userId]);

  useEffect(() => {
    const handleQuickTab = (event: Event) => {
      const tab = (event as CustomEvent<"contacts" | "rooms">).detail;
      if (tab !== "contacts" && tab !== "rooms") return;
      setActiveTab(tab);
      window.setTimeout(() => document.getElementById("call-tabs")?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
    };
    window.addEventListener("nexora:calls-tab", handleQuickTab);
    void load();
    const poll = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 3000);
    const ch = supabase
      .channel(`calls-${Math.random().toString(36).slice(2)}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "call_invites" },
        () => void load(),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "contacts" },
        () => void load(),
      )
      .subscribe();
    return () => {
      window.removeEventListener("nexora:calls-tab", handleQuickTab);
      window.clearInterval(poll);
      void supabase.removeChannel(ch);
    };
  }, [load]);

  useEffect(() => {
    if (!q.trim() || q.trim().length < 2) return setResults([]);
    const t = setTimeout(async () => {
      const { data } = await supabase.rpc("search_directory", { q: q.trim() });
      setResults(data ?? []);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const redeem = async (c: string) => {
    const { error } = await supabase.rpc("redeem_invite", { code: c.trim() });
    if (error) toast.error("That invite code isn't valid.");
    else {
      toast.success("Contact added");
      setCode("");
      void load();
    }
  };
  useEffect(() => {
    if (inviteCode) void redeem(inviteCode);
  }, [inviteCode]); // eslint-disable-line react-hooks/exhaustive-deps

  const request = async (id: string) => {
    const { error } = await supabase.from("contacts").insert({ requester: userId, addressee: id });
    toast[error ? "error" : "success"](
      error ? "Request already sent or not allowed." : "Contact request sent",
    );
    void load();
  };
  const respond = async (id: string, status: "accepted" | "declined") => {
    await supabase.from("contacts").update({ status }).eq("id", id);
    void load();
  };
  const blockContact = async (id: string) => {
    const { error } = await supabase.rpc("block_contact", { p_other_user_id: id });
    if (error) {
      toast.error("Could not block this contact.");
      return;
    }
    toast.success("Contact blocked. Any active call has been ended.");
    void load();
  };
  const unblockContact = async (id: string) => {
    const { data, error } = await supabase.rpc("unblock_contact", { p_other_user_id: id });
    if (error || !data) {
      toast.error("Could not unblock this contact.");
      return;
    }
    toast.success("Contact unblocked. Send a new request or invite to reconnect.");
    void load();
  };
  const rotateInvite = async () => {
    const { data, error } = await supabase.rpc("rotate_contact_invite");
    if (error || typeof data !== "string") {
      toast.error("Could not reset your invite link.");
      return;
    }
    setMe((current) => current ? { ...current, invite_code: data } : current);
    toast.success("Invite link reset. The previous link is no longer valid.");
  };
  const toggleDiscoverable = async () => {
  const { error } = await supabase
    .from("profiles")
    .update({ discoverable: !me?.discoverable })
    .eq("id", userId);

  if (error) {
    toast.error("Could not update discovery: " + error.message);
    return;
  }

  toast.success("Discovery setting updated");
  void load();
};
  const active = invites.find((call) => call.status === "accepted" || (call.status === "ringing" && Date.now() - Date.parse((call as Invite & { created_at?: string }).created_at ?? "") <= 75_000));
  const activeCallBusy = Boolean(active);
  const [startingCallFor, setStartingCallFor] = useState<{ callee: string; kind: "audio" | "video" } | null>(null);
  const startCall = async (callee: string, kind: "audio" | "video") => {
    if (startingCallFor) return;
    if (active) {
      // Never leave a tap looking dead: reopen the active call screen.
      window.dispatchEvent(new CustomEvent("nexora:call-invite-created", { detail: { invite: active } }));
      toast.info("Opening your active call…");
      return;
    }
    setStartingCallFor({ callee, kind });
    const toastId = toast.loading(kind === "video" ? "Starting video call…" : "Starting voice call…");
    try {
      const { data, error } = await (supabase as any).rpc("start_call", {
        p_callee_id: callee,
        p_kind: kind,
      });
      if (error || !data) {
        toast.error(`Could not start call: ${error?.message ?? "No call invitation was created."}`, { id: toastId });
        return;
      }
      if (data.status === "busy") {
        toast.error("This person or you are already on another call.", { id: toastId });
        return;
      }
      window.dispatchEvent(new CustomEvent("nexora:call-invite-created", { detail: { invite: data } }));
      toast.success(kind === "video" ? "Video call is ringing…" : "Voice call is ringing…", { id: toastId });
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not start the call.", { id: toastId });
    } finally {
      setStartingCallFor(null);
    }
  };

  const accepted = contacts.filter((c) => c.status === "accepted");
  const incomingReq = contacts.filter((c) => c.status === "pending" && c.addressee === userId);
  const blockedByMe = contacts.filter((c) => c.status === "blocked" && c.blocked_by === userId);
  const link =
    me?.invite_code && typeof window !== "undefined"
      ? `${window.location.origin}/calls?invite=${me.invite_code}`
      : "";

  const filteredHistory = recentCalls.filter((call) =>
    historyFilter === "all" || (historyFilter === "missed" ? call.status === "missed" : call.kind === historyFilter)
  );

  return (
    <div className="space-y-3.5">
      <div className="flex h-[52px] items-center gap-2.5 rounded-2xl border border-violet-300/20 bg-[#151026]/95 px-3.5"><Search className="h-4 w-4 shrink-0 text-[#7a769a]" /><input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") setActiveTab("contacts"); }} placeholder="Find people or paste invite code..." aria-label="Find people or paste invite code" className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-[#7a769a]" /><button type="button" onClick={() => setActiveTab("contacts")} className="h-[38px] rounded-xl bg-gradient-to-r from-sky-400 to-violet-500 px-[18px] text-[13px] font-extrabold text-white">Go</button></div>
      <div id="call-tabs" className="scroll-mt-4 grid grid-cols-4 gap-1 rounded-[18px] border border-violet-300/20 bg-[#140f24]/95 p-1.5">
        {([["recents", "Recents"], ["contacts", "Contacts"], ["invite", "Invite"], ["rooms", "Rooms"]] as const).map(([key, title]) => <button key={key} type="button" onClick={() => setActiveTab(key)} aria-pressed={activeTab === key} className={`h-10 rounded-[13px] border text-[13px] font-bold transition-colors ${activeTab === key ? "border-indigo-300/70 bg-indigo-500/25 text-white" : "border-transparent text-[#a6a3c4] hover:bg-white/5"}`}>{title}</button>)}
      </div>
      {activeTab === "recents" && <div className="rounded-[22px] border border-violet-300/20 bg-[#130e22]/95 p-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
        {[
          { label: "Call history", value: recentCalls.length, icon: Clock3, tone: "border-violet-300/15 bg-violet-400/10 text-violet-200" },
          { label: "Connected people", value: accepted.length, icon: ContactRound, tone: "border-emerald-300/15 bg-emerald-400/10 text-emerald-200" },
          { label: "Requests", value: incomingReq.length, icon: BellRing, tone: "border-amber-300/15 bg-amber-400/10 text-amber-200" },
          { label: "Active call", value: activeCallBusy ? "1" : "0", icon: Radio, tone: "border-cyan-300/15 bg-cyan-400/10 text-cyan-200" },
        ].map((item) => <div key={item.label} className={"rounded-2xl border p-3 shadow-[0_10px_30px_rgba(0,0,0,.18)] " + item.tone}><div className="flex items-center justify-between gap-2"><span className="text-[10px] font-medium opacity-75">{item.label}</span><item.icon className="h-4 w-4" /></div><p className="mt-2 text-2xl font-black text-white">{item.value}</p></div>)}
      </div>

      {activeTab === "recents" && <section className="space-y-3">
        <div className="flex items-center justify-between gap-2"><div><h2 className="text-sm font-bold text-white">Call activity</h2><p className="text-[11px] text-slate-400">Your latest incoming and outgoing calls</p></div><span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[10px] text-slate-300">{recentCalls.length} total</span></div>
        <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {(["all", "missed", "audio", "video"] as const).map((filter) => <button key={filter} type="button" onClick={() => setHistoryFilter(filter)} className={`shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-semibold capitalize ${historyFilter === filter ? "border-cyan-300/40 bg-cyan-300/15 text-cyan-100" : "border-white/10 bg-white/[0.03] text-slate-400"}`}>{filter}</button>)}
        </div>
        <div className="max-h-[368px] space-y-1.5 overflow-y-auto overflow-x-hidden pr-1 [scrollbar-color:rgba(139,92,246,.72)_transparent] [scrollbar-width:thin]">
          {!filteredHistory.length ? <p className="p-5 text-center text-xs text-slate-400">{recentCalls.length ? "No calls match this filter." : "Your call history will appear here."}</p> : filteredHistory.map((call) => {
            const otherId = call.caller === userId ? call.callee : call.caller;
            const missed = call.status === "missed";
            const direction = call.caller === userId ? "Outgoing" : "Incoming";
            const state = call.status === "missed" ? "Missed" : call.status === "busy" ? "Busy" : call.status === "declined" ? "Declined" : call.status === "cancelled" ? "Cancelled" : call.status === "ended" ? "Ended" : call.status === "failed" ? "Failed" : call.status === "accepted" ? "Connected" : "Ringing";
            return <div key={call.id} className="flex items-center justify-between gap-3 rounded-2xl border border-violet-300/10 bg-[#1c1531]/65 px-2.5 py-3">
              <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${missed ? "bg-rose-400/10 text-rose-300" : call.kind === "video" ? "bg-sky-400/10 text-sky-300" : "bg-emerald-400/10 text-emerald-300"}`}>{call.kind === "video" ? <Video className="h-4 w-4" /> : <Phone className="h-4 w-4" />}</div>
              <div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold text-white">{label(names[otherId])}</p><p className={`mt-0.5 text-[10px] ${missed ? "text-rose-300" : "text-slate-400"}`}>{direction} · {call.kind === "video" ? "Video" : "Voice"} · {state}</p></div>
              <div className="flex shrink-0 items-center gap-2"><time className="text-[10px] text-slate-500">{new Date(call.created_at).toLocaleDateString()}</time><button type="button" aria-label={`Call ${label(names[otherId])}`} onClick={() => void startCall(otherId, call.kind)} disabled={!!startingCallFor} className="grid h-10 w-10 place-items-center rounded-full border border-emerald-300/35 bg-emerald-400/15 text-emerald-300 disabled:opacity-40"><Phone className="h-4 w-4" /></button></div>
            </div>;
          })}
        </div>
      </section>}
      </div>}

      {activeTab === "contacts" && <section id="call-contacts" className="space-y-3">
        <div className="flex items-center justify-between"><div><h2 className="text-sm font-bold text-white">Your contacts</h2><p className="text-[11px] text-slate-400">Call people who accepted your connection</p></div><span className="text-xs text-cyan-200">{accepted.length} connected</span></div>
        <div className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-slate-500" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search Nexora members…" className="w-full rounded-xl border border-white/10 bg-[#101625] py-2.5 pl-9 pr-3 text-sm text-white outline-none placeholder:text-slate-500 focus:border-cyan-300/40" aria-label="Search directory" /></div>
        {accepted.length === 0 && <p className="rounded-2xl border border-dashed border-white/15 p-5 text-center text-xs text-slate-400">No contacts yet. Share your invite link to connect.</p>}
        <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#101625]/90">
          {accepted.map((c) => { const other = c.requester === userId ? c.addressee : c.requester; return <div key={c.id} className="flex items-center gap-3 border-b border-white/[0.06] px-3 py-3 last:border-0"><Avatar name={label(names[other])} size={38} /><div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold text-white">{label(names[other])}</p><p className="text-[10px] text-emerald-300">Connected contact</p></div><button type="button" aria-label={`Voice call ${label(names[other])}`} title="Voice call" disabled={!!startingCallFor} onClick={() => void startCall(other, "audio")} className="flex h-9 w-9 items-center justify-center rounded-full border border-emerald-300/30 bg-emerald-400/10 text-emerald-200 transition hover:bg-emerald-400/25 disabled:opacity-40"><Phone className="h-4 w-4" /></button><button type="button" aria-label={`Video call ${label(names[other])}`} title="Video call" disabled={!!startingCallFor} onClick={() => void startCall(other, "video")} className="flex h-9 w-9 items-center justify-center rounded-full border border-sky-300/30 bg-sky-400/10 text-sky-200 transition hover:bg-sky-400/25 disabled:opacity-40"><Video className="h-4 w-4" /></button><button type="button" aria-label={`Block ${label(names[other])}`} onClick={() => void blockContact(other)} className="px-1 text-[10px] text-rose-300">Block</button></div>; })}
        </div>
        {incomingReq.length > 0 && <div className="rounded-2xl border border-violet-300/20 bg-violet-400/[0.06] p-3"><h3 className="mb-2 text-xs font-bold text-violet-100">Contact requests</h3>{incomingReq.map((c) => <div key={c.id} className="flex items-center justify-between gap-2 border-t border-white/10 py-2 text-xs"><span>{label(names[c.requester])}</span><span className="flex gap-2"><button onClick={() => void respond(c.id, "accepted")} className="text-emerald-300">Accept</button><button onClick={() => void respond(c.id, "declined")} className="text-rose-300">Decline</button><button onClick={() => void blockContact(c.requester)} className="text-slate-400">Block</button></span></div>)}</div>}
        {results.length > 0 && <div className="rounded-2xl border border-white/10 bg-[#101625] p-2">{results.map((p) => { const relationship = contacts.find((c) => (c.requester === userId && c.addressee === p.id) || (c.requester === p.id && c.addressee === userId)); return <div key={p.id} className="flex items-center justify-between gap-2 py-2 text-xs"><span className="truncate">{label(p)}</span><Button size="sm" variant="outline" disabled={!!relationship} onClick={() => void request(p.id)}>{relationship?.status === "pending" ? "Pending" : "Add contact"}</Button></div>; })}</div>}
        {blockedByMe.length > 0 && <div className="rounded-2xl border border-white/10 bg-[#101625] p-3"><h3 className="mb-2 text-xs font-semibold">Blocked contacts</h3>{blockedByMe.map((c) => { const other = c.requester === userId ? c.addressee : c.requester; return <div key={c.id} className="flex items-center justify-between py-1 text-xs"><span>{label(names[other])}</span><button onClick={() => void unblockContact(other)} className="text-cyan-200">Unblock</button></div>; })}</div>}
      </section>}

      {activeTab === "invite" && <section className="space-y-3">
        <div><h2 className="text-sm font-bold text-white">Invite your people</h2><p className="text-[11px] text-slate-400">Connect first. Then start a private Nexora call.</p></div>
        <div className="rounded-2xl border border-violet-300/20 bg-[linear-gradient(135deg,rgba(139,92,246,.14),rgba(34,211,238,.06))] p-4">
          <div className="mb-2 flex items-center justify-between gap-2"><h3 className="text-xs font-bold text-violet-100">Your personal invite link</h3><button onClick={() => void rotateInvite()} className="inline-flex items-center gap-1 text-[10px] text-cyan-200"><RotateCw className="h-3 w-3" /> Reset</button></div>
          <div className="flex gap-2"><input readOnly value={link} aria-label="Invite link" className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/20 px-2 py-2 text-[10px] text-slate-200" /><button aria-label="Copy invite link" onClick={() => { void navigator.clipboard.writeText(link); toast.success("Invite link copied"); }} className="rounded-lg border border-cyan-300/25 bg-cyan-300/10 px-3 text-cyan-100"><Copy className="h-4 w-4" /></button></div>
          <p className="mt-2 text-[10px] leading-4 text-slate-400">People who open this link while signed in can connect with you.</p>
        </div>
        <form className="rounded-2xl border border-white/10 bg-[#101625] p-3" onSubmit={(e) => { e.preventDefault(); if (code.trim()) void redeem(code); }}><label htmlFor="call-invite-code" className="mb-2 block text-xs font-semibold">Have a friend's invite code?</label><div className="flex gap-2"><input id="call-invite-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Enter invite code" className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-white" /><Button type="submit" size="sm">Connect</Button></div></form>
        <label className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#101625] p-3 text-xs"><span><span className="block font-semibold text-white">Directory visibility</span><span className="text-[10px] text-slate-400">Let signed-in members find you by name</span></span><input type="checkbox" checked={!!me?.discoverable} onChange={toggleDiscoverable} className="h-4 w-4 accent-cyan-400" /></label>
        <div className="rounded-2xl border border-white/10 bg-[#101625] p-3"><p className="text-xs font-semibold">Quick connect</p><p className="mt-1 text-[10px] text-slate-400">Share your invite link to connect. QR quick-connect is not available in this build yet.</p></div>
        <section id="call-notifications" className="rounded-2xl border border-cyan-300/15 bg-[#101625]/90 p-3"><CallNotificationSettings userId={userId} /></section>
      </section>}

      {activeTab === "rooms" && <section id="call-rooms" className="space-y-3">
        <div><h2 className="text-sm font-bold text-white">Group rooms</h2><p className="text-[11px] text-slate-400">Start a room and share its link with your group.</p></div>
        <JitsiRoom audioOnly={false} />
        {activeCallBusy && <p className="rounded-xl border border-amber-300/20 bg-amber-300/10 p-3 text-xs text-amber-100">You have an active direct call. Finish it before starting another call.</p>}
      </section>}

      <section id="call-device-test" className="scroll-mt-24 space-y-2"><h3 className="text-xs font-bold text-slate-200">Device check</h3><CameraCheck /></section>
      <div className="rounded-2xl border border-cyan-300/15 bg-[#101625]/80 p-3"><div className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-cyan-200" /><p className="text-xs font-semibold text-white">Call privacy</p></div><p className="mt-1 text-[10px] leading-4 text-slate-400">Camera and microphone permissions are requested when you start or accept a call. Group rooms use the public Jitsi Meet service.</p></div>

    </div>
  );
}


function CameraCheck() {
  const video = useRef<HTMLVideoElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (video.current) video.current.srcObject = stream;
  }, [stream]);
  useEffect(() => () => stream?.getTracks().forEach((t) => t.stop()), [stream]);
  const test = async () => {
    setErr("");
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("unsupported");
      setStream(await navigator.mediaDevices.getUserMedia({ video: true, audio: true }));
    } catch (e) {
      setErr(
        e instanceof DOMException && e.name === "NotAllowedError"
          ? "Camera/mic permission denied. Allow it in your browser settings."
          : "Camera or microphone unavailable.",
      );
    }
  };
  return (
    <Panel className="mt-4">
      <div className="flex items-center justify-between">
        <h2 className="font-display font-semibold">Check camera & mic</h2>
        {stream ? (
          <Button variant="outline" size="sm" onClick={() => setStream(null)}>
            Stop preview
          </Button>
        ) : (
          <Button variant="outline" size="sm" onClick={test}>
            <Video className="h-4 w-4" /> Test camera & mic
          </Button>
        )}
      </div>
      {stream ? (
        <video
          ref={video}
          autoPlay
          muted
          playsInline
          className="mt-3 aspect-video w-full rounded-xl bg-muted"
        />
      ) : (
        <p className="mt-1 text-sm text-muted-foreground">Check your camera and mic before a call.</p>
      )}
      {err && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {err}
        </p>
      )}
    </Panel>
  );
}


function JitsiRoom({ audioOnly = false }: { audioOnly?: boolean }) {
  const [room, setRoom] = useState<string | null>(null);
  return (
    <Panel className="mt-4">
      <div className="flex items-center justify-between">
        <h2 className="font-display font-semibold">{audioOnly ? "Audio watch-along (Jitsi Meet)" : "Group room (Jitsi Meet)"}</h2>
        {room ? (
          <span className="flex flex-wrap justify-end gap-1.5">
            <Button variant="outline" size="sm" onClick={() => setRoom(`nexora-${crypto.randomUUID()}`)}><RotateCw className="h-4 w-4" /> New room</Button>
            <Button variant="outline" size="sm" onClick={() => { void navigator.clipboard.writeText(`https://meet.jit.si/${room}`); toast.success("Room link copied"); }}><Copy className="h-4 w-4" /> Copy link</Button>
            <Button variant="destructive" size="sm" onClick={() => setRoom(null)}><PhoneOff className="h-4 w-4" /> Leave</Button>
          </span>
        ) : (
          <Button size="sm" onClick={() => setRoom(`nexora-${crypto.randomUUID()}`)}>
            <Video className="h-4 w-4" /> Start room
          </Button>
        )}
      </div>
      {room ? (
        <>
          <iframe
            title="Jitsi room"
            src={`https://meet.jit.si/${room}${audioOnly ? "#config.startWithVideoMuted=true&config.startAudioOnly=true&config.disableVideo=true" : ""}`}
            allow={audioOnly ? "microphone; fullscreen" : "camera; microphone; display-capture; fullscreen"}
            className="mt-3 aspect-video w-full rounded-xl border"
          />
          <p className="mt-2 text-xs text-muted-foreground">
            Share link: https://meet.jit.si/{room} — mic, camera and screen share are controlled
            inside the room. Hosted by the public Jitsi service, which may ask you to sign in to
            start.
          </p>
        </>
      ) : (
        <p className="mt-1 text-sm text-muted-foreground">
          {audioOnly ? "Opens an audio-first watch-along room with video disabled." : "Opens a group room with a random name on meet.jit.si."}
        </p>
      )}
    </Panel>
  );
      }
        
