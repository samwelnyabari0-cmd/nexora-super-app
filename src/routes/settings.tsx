import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  ArrowLeft, Ban, Bell, Bookmark, Check, ChevronRight, CircleHelp, CreditCard, Eye,
  FileText, Globe2, LockKeyhole, LogOut, MessageCircle, Search, Settings2,
  ShieldAlert, ShieldCheck, Sparkles, UserRound, Wallet, Wifi, Accessibility,
  Share2, VolumeX, Clock3, type LucideIcon,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";
import { useWorkspace, type Preferences, type ThemeMode } from "@/features/core/workspace";
import { Avatar, PageHeader } from "@/components/nexora/ui";
import { OfflinePackManager } from "@/components/nexora/OfflinePackManager";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "Accounts Center & Settings — NEXORA" },
      { name: "description", content: "Manage your NEXORA account, privacy, accessibility, community standards and safety resources." },
      { property: "og:title", content: "Accounts Center & Settings — NEXORA" },
      { property: "og:description", content: "Manage your Nexora profile, account security, privacy, accessibility and app experience." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Settings,
});

type BooleanPreference = Exclude<keyof Preferences, "themeMode">;
type Report = { target_id: string; reason: string; status: string; created_at?: string };
type SettingGroupProps = { title: string; subtitle: string; icon: LucideIcon; tint: string; children: ReactNode; defaultOpen?: boolean };

function SettingGroup({ title, subtitle, icon: Icon, tint, children, defaultOpen = false }: SettingGroupProps) {
  return (
    <details open={defaultOpen} data-theme-surface className="group overflow-hidden rounded-2xl border shadow-sm">
      <summary className="flex cursor-pointer list-none items-center gap-3 p-4 [&::-webkit-details-marker]:hidden">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tint}`}><Icon className="h-5 w-5" /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">{title}</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">{subtitle}</span>
        </span>
        <ChevronRight className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-90" />
      </summary>
      <div className="border-t border-white/[0.06] px-3 pb-2">{children}</div>
    </details>
  );
}

function SettingLink({ to, label, description, icon: Icon, value, tint = "bg-violet-500/10 text-violet-300" }: {
  to: string; label: string; description?: string; icon: LucideIcon; value?: string; tint?: string;
}) {
  return (
    <Link to={to as never} className="flex items-center gap-3 rounded-xl px-2 py-3 transition-colors hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400">
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${tint}`}><Icon className="h-[18px] w-[18px]" /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{label}</span>
        {description && <span className="mt-0.5 block text-xs text-muted-foreground">{description}</span>}
      </span>
      {value && <span className="text-xs font-medium text-muted-foreground">{value}</span>}
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
    </Link>
  );
}

function Settings() {
  const { preferences, setPreferences, muted, toggleMute } = useWorkspace();
  const { user } = useSession();
  const navigate = useNavigate();
  const meta = (user?.user_metadata ?? {}) as Record<string, string | undefined>;
  const shownName = meta.display_name ?? meta.full_name ?? user?.email?.split("@")[0] ?? "Nexora user";
  const handle = meta.handle ? `@${meta.handle}` : user?.email ?? "@nexora";
  const [profileAvatarUrl, setProfileAvatarUrl] = useState<string | null>(meta.avatar_url ?? null);
  const [searchQuery, setSearchQuery] = useState("");
  const [savedReports, setSavedReports] = useState<Report[]>([]);
  const [mutedProfiles, setMutedProfiles] = useState<Array<{ id: string; display_name: string | null; handle: string | null; avatar_url: string | null }>>([]);
  const [showOnlineStatus, setShowOnlineStatus] = useState(true);
  const [showLastSeen, setShowLastSeen] = useState(true);
  const [dmPrivacy, setDmPrivacy] = useState<"mutuals" | "followers" | "off">("followers");
  const [copiedProfile, setCopiedProfile] = useState(false);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const hasMatch = (...terms: string[]) => !normalizedQuery || terms.some((term) => term.toLowerCase().includes(normalizedQuery));

  useEffect(() => {
    if (!user) { setProfileAvatarUrl(null); return; }
    let active = true;
    void (supabase as any).from("profiles").select("avatar_url").eq("id", user.id).maybeSingle()
      .then(({ data, error }: { data: { avatar_url?: string | null } | null; error: unknown }) => {
        if (active && !error) setProfileAvatarUrl(data?.avatar_url ?? null);
      });
    return () => { active = false; };
  }, [user?.id]);

  useEffect(() => {
    let active = true;
    if (!user || muted.length === 0) { setMutedProfiles([]); return; }
    void (supabase as any).rpc("get_post_author_profiles", { target_user_ids: muted })
      .then(({ data, error }: { data: Array<{ id: string; display_name: string | null; handle: string | null; avatar_url: string | null }> | null; error: unknown }) => {
        if (!active) return;
        if (error) { console.error("Could not load muted account profiles:", error); setMutedProfiles([]); }
        else setMutedProfiles(data ?? []);
      });
    return () => { active = false; };
  }, [user?.id, muted]);

  useEffect(() => {
    if (!user) return;
    void (supabase as any).from("user_presence").select("show_online, show_last_seen").eq("user_id", user.id).maybeSingle()
      .then(({ data, error }: { data: { show_online?: boolean; show_last_seen?: boolean } | null; error: unknown }) => {
        if (error) { toast.error("Could not load online status settings."); return; }
        if (data) {
          setShowOnlineStatus(data.show_online ?? true);
          setShowLastSeen(data.show_last_seen ?? true);
        }
      });
  }, [user?.id]);

  useEffect(() => {
    if (!user) { setSavedReports([]); return; }
    void (supabase as any).from("reports").select("target_id, reason, status, created_at").order("created_at", { ascending: false })
      .then(({ data, error }: { data: Report[] | null; error: unknown }) => {
        if (!error && data) setSavedReports(data);
      });
    void (supabase as any).from("profiles").select("settings").eq("id", user.id).maybeSingle()
      .then(({ data, error }: { data: { settings?: Record<string, boolean> } | null; error: unknown }) => {
        if (!error && data?.settings) setPreferences((current) => ({ ...current, ...data.settings }));
      });
  }, [setPreferences, user?.id]);

  useEffect(() => {
    if (!user) { setDmPrivacy("followers"); return; }
    let active = true;
    void (supabase as any).from("profiles").select("settings").eq("id", user.id).maybeSingle()
      .then(({ data, error }: { data: { settings?: Record<string, unknown> } | null; error: unknown }) => {
        if (!active || error) return;
        const value = data?.settings?.dm_privacy;
        setDmPrivacy(value === "mutuals" || value === "off" ? value : "followers");
      });
    return () => { active = false; };
  }, [user?.id]);

  async function updateDmPrivacy(value: "mutuals" | "followers" | "off") {
    if (!user) return;
    const previous = dmPrivacy;
    setDmPrivacy(value);
    const { data, error: loadError } = await (supabase as any).from("profiles").select("settings").eq("id", user.id).maybeSingle();
    if (loadError) { setDmPrivacy(previous); toast.error("Could not load your privacy settings."); return; }
    const nextSettings = { ...(data?.settings ?? {}), dm_privacy: value };
    const { error } = await (supabase as any).from("profiles").update({ settings: nextSettings }).eq("id", user.id);
    if (error) { setDmPrivacy(previous); toast.error("Could not save your message privacy setting."); }
    else toast.success("Message privacy updated.");
  }

  async function updatePresenceSetting(column: "show_online" | "show_last_seen", value: boolean) {
    if (!user) return;
    const setter = column === "show_online" ? setShowOnlineStatus : setShowLastSeen;
    const previous = column === "show_online" ? showOnlineStatus : showLastSeen;
    setter(value);
    const { error } = await (supabase as any).from("user_presence").upsert({ user_id: user.id, [column]: value }, { onConflict: "user_id" });
    if (error) { setter(previous); toast.error("Could not save your online status setting."); }
  }

  function updatePreference(key: BooleanPreference, value: boolean) {
    setPreferences((current) => {
      const next = { ...current, [key]: value, ...(key === "highContrast" ? { themeMode: value ? "highContrast" as ThemeMode : current.themeMode === "highContrast" ? "obsidian" as ThemeMode : current.themeMode } : {}) };
      if (user) void (async () => {
        const { data } = await (supabase as any).from("profiles").select("settings").eq("id", user.id).maybeSingle();
        await (supabase as any).from("profiles").update({ settings: { ...(data?.settings ?? {}), ...next, dm_privacy: dmPrivacy } }).eq("id", user.id);
      })();
      return next;
    });
  }

  async function logOut() {
    const { error } = await supabase.auth.signOut();
    if (error) return toast.error("Could not log out. Please try again.");
    void navigate({ to: "/auth" });
  }

  async function shareProfile() {
    const profileUrl = `${window.location.origin}/profile${meta.handle ? `?handle=${encodeURIComponent(meta.handle)}` : ""}`;
    try {
      if (navigator.share) await navigator.share({ title: `Find ${shownName} on Nexora`, url: profileUrl });
      else {
        await navigator.clipboard.writeText(profileUrl);
        setCopiedProfile(true);
        toast.success("Profile link copied.");
        window.setTimeout(() => setCopiedProfile(false), 1800);
      }
    } catch (error) {
      if ((error as Error).name !== "AbortError") toast.error("Could not share your profile.");
    }
  }

  const reportTitle = (reason: string) => {
    const value = reason.toLowerCase();
    if (value.includes("harass")) return "Harassment report";
    if (value.includes("spam")) return "Spam report";
    if (value.includes("imperson")) return "Impersonation report";
    if (value.includes("violence")) return "Violence report";
    if (value.includes("hate")) return "Hateful content report";
    return "Content report";
  };
  const reportStatus = (status: string) => {
    const resolved = ["resolved", "closed", "reviewed", "actioned"].includes(status.toLowerCase());
    return <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold capitalize ${resolved ? "bg-emerald-500/15 text-emerald-300" : "bg-amber-500/15 text-amber-300"}`}>{resolved ? "Resolved" : "Open"}</span>;
  };
  const reportDate = (value?: string) => value ? new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "Date unavailable";
  const openReports = savedReports.filter((report) => !["resolved", "closed", "reviewed", "actioned"].includes(report.status.toLowerCase())).length;

  const preferenceGroups: { title: string; fields: { key: BooleanPreference; label: string; icon: LucideIcon; terms: string[] }[] }[] = [
    { title: "Profile & visibility", fields: [{ key: "privateProfile", label: "Private profile", icon: LockKeyhole, terms: ["private", "profile", "visibility"] }] },
    { title: "Notifications", fields: [{ key: "activityNotices", label: "Activity notifications", icon: Bell, terms: ["notifications", "activity", "alerts"] }] },
    { title: "Accessibility & display", fields: [{ key: "largeText", label: "Larger text", icon: Accessibility, terms: ["accessibility", "text", "display"] }, { key: "reduceMotion", label: "Reduce motion", icon: Eye, terms: ["motion", "animation", "accessibility"] }, { key: "highContrast", label: "Higher contrast", icon: Settings2, terms: ["contrast", "accessibility", "display"] }] },
  ];

  const visibleGroups = ({
    account: hasMatch("account", "profile", "security", "password", "wallet", "payout", "subscription", "plans", "creator", "studio", "payments", "pro"),
    media: hasMatch("offline", "commute", "download", "data saver", "video quality", "saved", "archive", "activity", "feed", "recommendations", "media"),
    privacy: hasMatch("privacy", "visibility", "online", "last seen", "messages", "mentions", "muted", "restricted", "blocked"),
    safety: hasMatch("safety", "reports", "moderation", "spam", "harassment"),
    experience: hasMatch("accessibility", "display", "larger text", "reduce motion", "contrast", "language", "region", "notifications", "theme", "appearance", "dark mode", "light mode"),
    support: hasMatch("help", "support", "about", "terms", "privacy policy", "logout", "sign out", "session"),
  });

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-8">
      <div className="sticky top-0 z-20 -mx-3 border-b border-white/[0.06] bg-background/90 px-3 py-2 backdrop-blur-xl sm:-mx-4 sm:px-4">
        <div className="flex items-center justify-between gap-3">
          <PageHeader title="Accounts Center & Settings" subtitle={user ? "Your profile, account controls and app experience" : "Sign in to sync your settings"} />
          {user && <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300"><Check className="h-3 w-3" /> Synced</span>}
        </div>
        <label data-theme-surface className="mt-2 flex h-11 items-center gap-2 rounded-xl border px-3 focus-within:border-violet-400/60">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Search settings, privacy, wallet, or tools…" className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground" aria-label="Search settings" />
          {searchQuery && <button type="button" onClick={() => setSearchQuery("")} className="text-xs text-violet-300">Clear</button>}
        </label>
      </div>

      {!normalizedQuery && (user ? (
        <div data-theme-surface className="flex items-center gap-3 rounded-2xl border p-4">
          <Avatar name={shownName} src={profileAvatarUrl} size={48} storyUserId={user?.id} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{shownName}</p>
            <p className="truncate text-xs text-muted-foreground">{handle}</p>
          </div>
          <Button asChild size="sm" variant="outline" className="rounded-full"><Link to="/account">Edit</Link></Button>
          <Button type="button" size="icon" variant="ghost" className="h-9 w-9 rounded-full" aria-label="Share profile" onClick={() => void shareProfile()}><Share2 className="h-4 w-4" /></Button>
        </div>
      ) : (
        <div data-theme-surface className="flex items-center justify-between gap-3 rounded-2xl border p-4">
          <div><p className="text-sm font-semibold">Sign in to sync settings</p><p className="text-xs text-muted-foreground">Wallet, preferences and profile</p></div>
          <Button asChild size="sm"><Link to="/auth">Sign in</Link></Button>
        </div>
      ))}

      {visibleGroups.account && <SettingGroup title="Account & fintech" subtitle="Security, wallet, plans and creator tools" icon={ShieldCheck} tint="bg-violet-500/15 text-violet-300" defaultOpen={!normalizedQuery}>
        {hasMatch("profile", "personal information", "edit profile") && <SettingLink to="/profile-settings" label="Profile information" description="Photo, name, handle, bio, links and account type" icon={UserRound} />}
        {hasMatch("account", "security", "password", "2fa") && <SettingLink to="/account" label="Account & security" description="Password, sign-in and account details" icon={ShieldCheck} />}
        {hasMatch("account", "status", "health", "restriction", "review") && <SettingLink to="/account-status" label="Account status" description="Restrictions, recommendations and creator standing" icon={ShieldAlert} tint="bg-amber-500/10 text-amber-300" />}
        {hasMatch("wallet", "payout", "payments", "kes", "mpesa") && <SettingLink to="/wallet" label="Wallet & payouts" description="Balance, transactions and payout settings" icon={Wallet} value="KES" tint="bg-emerald-500/15 text-emerald-300" />}
        {hasMatch("subscription", "plans", "pro") && <SettingLink to="/subscriptions" label="Nexora Pro & plans" description="Manage your plan and billing" icon={CreditCard} value="View plans" />}
        {hasMatch("creator", "studio", "analytics", "business") && <SettingLink to="/profile-settings" label="Creator & App Studio" description="Profile type and creator or business tools" icon={Sparkles} />}
      </SettingGroup>}

      {visibleGroups.media && <SettingGroup title="Content, media & offline" subtitle="Downloads, saved content and your feed" icon={Wifi} tint="bg-cyan-500/15 text-cyan-300" defaultOpen={!normalizedQuery}>
        {hasMatch("offline", "commute", "download", "daily commute") && <div className="py-3"><div className="mb-2 flex items-center gap-2 text-sm font-medium"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-300"><Wifi className="h-4 w-4" /></span>Offline & Daily Commute Pack</div><OfflinePackManager /></div>}
        {hasMatch("saved", "archive", "bookmarks", "watch history", "activity") && <SettingLink to="/saved" label="Saved, archive & activity" description="Your saved posts and viewing activity" icon={Bookmark} />}
        {hasMatch("feed", "recommendations", "interests") && <SettingLink to="/profile-settings" label="Feed & recommendation preferences" description="Manage interests used to personalize your feed" icon={Sparkles} />}
      </SettingGroup>}

      {visibleGroups.privacy && <SettingGroup title="Privacy & interactions" subtitle="Control who can see and contact you" icon={LockKeyhole} tint="bg-blue-500/15 text-blue-300" defaultOpen={!normalizedQuery}>
        {user && <div className="py-2">
          <p className="px-2 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Profile & visibility</p>
          <div className="flex items-center gap-3 rounded-xl px-2 py-3"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-500/10 text-blue-300"><Eye className="h-[18px] w-[18px]" /></span><span className="min-w-0 flex-1"><span className="block text-sm font-medium">Show online status</span><span className="text-xs text-muted-foreground">Let connections see when you're online</span></span><span className="text-xs text-muted-foreground">{showOnlineStatus ? "On" : "Off"}</span><Switch aria-label="Show Online Status" checked={showOnlineStatus} onCheckedChange={(value) => void updatePresenceSetting("show_online", value)} /></div>
          <div className="flex items-center gap-3 rounded-xl px-2 py-3"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-500/10 text-blue-300"><Clock3 className="h-[18px] w-[18px]" /></span><span className="min-w-0 flex-1"><span className="block text-sm font-medium">Show last seen</span><span className="text-xs text-muted-foreground">Control your last active time visibility</span></span><span className="text-xs text-muted-foreground">{showLastSeen ? "On" : "Off"}</span><Switch aria-label="Show Last Seen" checked={showLastSeen} onCheckedChange={(value) => void updatePresenceSetting("show_last_seen", value)} /></div>
          <div className="flex items-center gap-3 rounded-xl px-2 py-3"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-500/10 text-blue-300"><MessageCircle className="h-[18px] w-[18px]" /></span><span className="min-w-0 flex-1"><span className="block text-sm font-medium">Who can message you</span><span className="text-xs text-muted-foreground">Others outside this group go to Requests</span></span><select aria-label="Who can message you" value={dmPrivacy} onChange={(event) => void updateDmPrivacy(event.target.value as "mutuals" | "followers" | "off")} className="max-w-[145px] rounded-lg border bg-background px-2 py-2 text-xs"><option value="mutuals">Mutual followers</option><option value="followers">Followers</option><option value="off">No one</option></select></div>
        </div>}
        {preferenceGroups[0].fields.filter((field) => hasMatch(field.label, ...field.terms)).map(({ key, label, icon: Icon }) => <div key={key} className="flex items-center gap-3 rounded-xl px-2 py-3"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-500/10 text-blue-300"><Icon className="h-[18px] w-[18px]" /></span><span className="min-w-0 flex-1 text-sm font-medium">{label}</span><span className="text-xs text-muted-foreground">{preferences[key] ? "On" : "Off"}</span><Switch aria-label={label} checked={preferences[key]} onCheckedChange={(value) => updatePreference(key, value)} /></div>)}
        <div className="flex items-center gap-3 rounded-xl px-2 py-3"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-500/10 text-blue-300"><VolumeX className="h-[18px] w-[18px]" /></span><span className="min-w-0 flex-1"><span className="block text-sm font-medium">Muted creators</span><span className="text-xs text-muted-foreground">Manage accounts you've muted</span></span><span className="text-xs text-muted-foreground">{muted.length} <ChevronRight className="ml-1 inline h-3 w-3" /></span></div>
        {muted.length > 0 && muted.map((id) => {
          const person = mutedProfiles.find((profile) => profile.id === id);
          return <div key={id} className="flex items-center gap-3 border-t border-white/[0.05] px-2 py-3"><Avatar name={person?.display_name ?? person?.handle ?? "NEXORA member"} src={person?.avatar_url} size={34} /><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{person?.display_name ?? "NEXORA member"}</p><p className="truncate text-xs text-muted-foreground">@{person?.handle ?? "account"}</p></div><Button size="sm" variant="outline" onClick={() => toggleMute(id)}>Unmute</Button></div>;
        })}
        <SettingLink to="/blocked-accounts" label="Blocked accounts" description="Hide their posts from main feeds and block new direct messages" icon={Ban} tint="bg-red-500/10 text-red-300" />
        {!user && <p className="px-2 py-3 text-xs text-muted-foreground">Sign in to manage privacy and interaction settings.</p>}
      </SettingGroup>}

      {visibleGroups.safety && <SettingGroup title="Safety & moderation reports" subtitle={`${openReports} open · ${savedReports.length} total reports`} icon={ShieldAlert} tint="bg-amber-500/15 text-amber-300">
        {!user ? <p className="py-3 text-sm text-muted-foreground">Sign in to view your reports.</p> : savedReports.length === 0 ? <p className="py-3 text-sm text-muted-foreground">You haven't submitted any reports.</p> : savedReports.map((report, index) => <div key={`${report.target_id}-${index}`} className="flex items-center gap-3 border-b border-white/[0.05] py-3 last:border-0"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/10 text-amber-300"><FileText className="h-4 w-4" /></span><span className="min-w-0 flex-1"><span className="block text-sm font-medium">{reportTitle(report.reason)}</span><span className="text-xs text-muted-foreground">{reportDate(report.created_at)}</span></span>{reportStatus(report.status)}</div>)}
      </SettingGroup>}

      {visibleGroups.experience && <SettingGroup title="App experience & accessibility" subtitle="Notifications, display and regional preferences" icon={Accessibility} tint="bg-purple-500/15 text-purple-300" defaultOpen={!normalizedQuery}>
        {hasMatch("theme", "appearance", "dark mode", "light mode", "high contrast") && <div className="space-y-3 px-2 py-3" data-theme-surface>
          <div><p className="text-sm font-semibold">Theme appearance</p><p className="mt-0.5 text-xs text-muted-foreground">Choose how NEXORA looks across screens and cards.</p></div>
          <div className="grid grid-cols-3 gap-2" role="group" aria-label="Theme appearance">
            {([{ value: "obsidian", label: "Dark", detail: "Obsidian" }, { value: "highContrast", label: "High contrast", detail: "Black" }, { value: "light", label: "Light", detail: "Mist" }] as const).map((item) => <button key={item.value} type="button" aria-pressed={item.value === "highContrast" ? preferences.highContrast : preferences.themeMode === item.value && !preferences.highContrast} onClick={() => {
              const next = { ...preferences, themeMode: item.value as ThemeMode, highContrast: item.value === "highContrast" };
              setPreferences(next);
              try { window.localStorage.setItem("nexora-theme-mode", item.value); } catch { /* storage may be unavailable */ }
              if (user) void (async () => {
                const { data } = await (supabase as any).from("profiles").select("settings").eq("id", user.id).maybeSingle();
                const { error } = await (supabase as any).from("profiles").update({ settings: { ...(data?.settings ?? {}), ...next, dm_privacy: dmPrivacy } }).eq("id", user.id);
                if (error) toast.error("Theme saved on this device, but could not sync to your account.");
              })();
            }} className="rounded-xl border px-2 py-3 text-left transition-colors" style={{ background: (item.value === "highContrast" ? preferences.highContrast : preferences.themeMode === item.value && !preferences.highContrast) ? "var(--nx-bg-elevated)" : "var(--nx-bg-surface)", borderColor: (item.value === "highContrast" ? preferences.highContrast : preferences.themeMode === item.value && !preferences.highContrast) ? "var(--nx-accent)" : "var(--nx-border)", color: "var(--nx-text-primary)" }}><span className="block text-xs font-semibold">{item.label}</span><span className="mt-1 block text-[10px]" style={{ color: "var(--nx-text-secondary)" }}>{item.detail}</span></button>)}
          </div>
          <div className="flex items-center gap-2 rounded-xl border p-3" style={{ borderColor: "var(--nx-border)", background: "var(--nx-bg-elevated)" }}><span className="h-3 w-3 rounded-full" style={{ background: "var(--nx-accent)" }} /><p className="text-xs" style={{ color: "var(--nx-text-secondary)" }}>Dark mode keeps NEXORA’s obsidian identity. High contrast uses black surfaces and stronger outlines. Light mode uses clean, bright surfaces.</p></div>
        </div>}
        {preferenceGroups.slice(1).flatMap((group) => group.fields).filter((field) => hasMatch(field.label, ...field.terms)).map(({ key, label, icon: Icon }) => <div key={key} className="flex items-center gap-3 rounded-xl px-2 py-3"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-purple-500/10 text-purple-300"><Icon className="h-[18px] w-[18px]" /></span><span className="min-w-0 flex-1 text-sm font-medium">{label}</span><span className="text-xs text-muted-foreground">{preferences[key] ? "On" : "Off"}</span><Switch aria-label={label} checked={preferences[key]} onCheckedChange={(value) => updatePreference(key, value)} /></div>)}
        {hasMatch("language", "region", "kiswahili", "currency") && <div className="flex items-center gap-3 rounded-xl px-2 py-3"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-purple-500/10 text-purple-300"><Globe2 className="h-[18px] w-[18px]" /></span><span className="min-w-0 flex-1"><span className="block text-sm font-medium">Language & region</span><span className="text-xs text-muted-foreground">Language and currency preferences</span></span><span className="text-xs text-muted-foreground">English · KES</span></div>}
      </SettingGroup>}

      {visibleGroups.support && <SettingGroup title="Support & session" subtitle="Get help, learn about Nexora and manage your session" icon={CircleHelp} tint="bg-amber-500/15 text-amber-300">
        {hasMatch("help", "support", "assistant", "faq") && <SettingLink to="/help" label="Help Center & Nexora Assistant" description="FAQs, feedback and support" icon={CircleHelp} tint="bg-amber-500/10 text-amber-300" />}
        {hasMatch("about", "terms", "privacy policy", "version", "community guidelines", "child safety", "deletion") && (
          <div className="space-y-1 py-2">
            <SettingLink to="/privacy-policy" label="Privacy Policy" description="Data we process, service providers and your choices" icon={LockKeyhole} tint="bg-amber-500/10 text-amber-300" />
            <SettingLink to="/terms" label="Terms of Use" description="Rules for accounts, content, purchases and platform use" icon={FileText} tint="bg-amber-500/10 text-amber-300" />
            <SettingLink to="/community-guidelines" label="Community Guidelines" description="Content standards, reporting and enforcement" icon={ShieldAlert} tint="bg-amber-500/10 text-amber-300" />
            <SettingLink to="/child-safety" label="Child Safety Standards" description="Urgent reporting and child-protection rules" icon={ShieldCheck} tint="bg-amber-500/10 text-amber-300" />
            <SettingLink to="/privacy" label="Identity verification privacy notice" description="How manual identity checks are handled" icon={LockKeyhole} tint="bg-amber-500/10 text-amber-300" />
            <SettingLink to="/account-deletion" label="Account and data deletion" description="Request deletion without signing in" icon={UserRound} tint="bg-amber-500/10 text-amber-300" />
          </div>
        )}
        {user && hasMatch("logout", "sign out", "session") && <Button variant="outline" className="my-2 w-full border-red-500/20 text-red-300 hover:bg-red-500/10" onClick={() => void logOut()}><LogOut className="mr-2 h-4 w-4" /> Log out</Button>}
      </SettingGroup>}

      {normalizedQuery && !Object.values(visibleGroups).some(Boolean) && <div data-theme-surface className="rounded-2xl border p-6 text-center"><Search className="mx-auto h-6 w-6 text-muted-foreground" /><p className="mt-2 text-sm font-medium">No matching settings</p><p className="mt-1 text-xs text-muted-foreground">Try a different keyword, such as privacy, wallet or contrast.</p></div>}
      {copiedProfile && <p className="text-center text-xs text-emerald-300">Profile link copied</p>}
    </div>
  );
}
