import { NexoraMediaThumbnail } from "@/components/nexora/NexoraMediaThumbnail";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  ShieldCheck, CloudUpload, Grid3X3, Share2, Pencil, Heart, MessageCircle,
  Trash2, X,
} from "lucide-react";
import { useSocialGraph } from "@/features/social/useSocialGraph";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";
import { useApp } from "@/features/core/store";
import { Button } from "@/components/ui/button";
import { useNexoraConfirm } from "@/components/nexora/NexoraConfirmProvider";

import { Avatar } from "@/components/nexora/ui";
import { ProfileBadges } from "@/components/nexora/ProfileBadges";
import { SuggestedAccounts } from "@/components/nexora/SuggestedAccounts";
import { ProfileCommandHub, type ProfileActivityStatus, type ProfileGridFilter } from "@/components/nexora/ProfileCommandHub";
import { ProfileHighlightsRow } from "@/components/nexora/ProfileHighlightsRow";
import { ProfileOwnerInsights } from "@/components/nexora/ProfileOwnerInsights";
import { ProfileChannelPill } from "@/components/nexora/ProfileChannelPill";
import { CreatorPaymentActions } from "@/components/nexora/CreatorPaymentActions";
import { Switch } from "@/components/ui/switch";
import { ProfilePostDetail } from "@/components/nexora/ProfilePostDetail";
import { OwnCollabsGrid } from "@/components/nexora/OwnCollabsGrid";
import { MediaComments } from "@/components/nexora/MediaComments";
import { recordUserMediaPostImpression, recordUserMediaPostView } from "@/lib/post-views";
import { useStrictMediaItems, type StrictFeedType } from "@/components/nexora/StrictMediaFeed";
import type { Post } from "@/features/core/data";
import { sortProfileGridPosts } from "@/lib/profile-grid-order";
export const Route = createFileRoute("/profile")({
  validateSearch: (search: Record<string, unknown>) => ({
    handle: typeof search.handle === "string" ? search.handle : "",
    explore: search.explore === true || search.explore === "1",
  }),
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { title: "Profile & Pulse Passport — NEXORA" },
      { name: "description", content: "Control your portable identity, interests and privacy." },
      { property: "og:title", content: "Profile — NEXORA" },
      { property: "og:description", content: "Your Pulse Passport." },
    ],
  }),
  component: Profile,
});

const accountTypes = [
  { value: "personal", label: "Personal / Viewer", description: "Consume, save, follow, DM, upload and tip." },
  { value: "creator", label: "Creator", description: "Creator Studio, analytics and monetization tools." },
  { value: "business", label: "Business / Merchant", description: "Ads, storefront, product tags and customer tools." },
] as const;
const profileCategories = [
  ["tech", "Tech & Gaming"], ["sports", "Sports & Health"], ["arts", "Arts & Creative"],
  ["business", "Business / Sales"], ["music", "Music & Audio"], ["education", "Education & Lifestyle"],
] as const;

function Profile() {
  const navigate = useNavigate();
  const { handle: publicHandle } = Route.useSearch();

  useEffect(() => {
    const normalizedHandle = publicHandle.trim().replace(/^@+/, "");
    if (normalizedHandle) {
      void navigate({ to: "/profile/$handle", params: { handle: normalizedHandle }, replace: true });
    }
  }, [publicHandle, navigate]);

  if (publicHandle.trim()) {
    return (
      <div className="p-8 text-center">
        Loading profile...
      </div>
    );
  }



  return <OwnProfile />;
} 
  function OwnProfile() {
  const { passport, updatePassport, posts } = useApp();
  const { user, ready } = useSession();
  const userId = user?.id;
  const { followers, following } = useSocialGraph();
  const [bio, setBio] = useState(passport.bio);
  const [bioLinks, setBioLinks] = useState<Array<{ title: string; url: string }>>([]);
  const [privateProfile, setPrivateProfile] = useState(
    Boolean(user?.user_metadata?.private_profile),
  );
  const [savingPrivacy, setSavingPrivacy] = useState(false);
  const [socialTab, setSocialTab] = useState<"posts" | "reels" | "videos" | "collabs" | "saved" | "followers" | "following" | "suggested">("posts");
  const [accountType, setAccountType] = useState<"personal" | "creator" | "business">(user?.user_metadata?.account_type ?? "personal");
  const [profileCategory, setProfileCategory] = useState<string>(user?.user_metadata?.profile_category ?? "");
  const [connections, setConnections] = useState<
    Array<{ id: string; display_name: string | null; handle: string | null; avatar_url: string | null }>
  >([]);
  const [connectionsLoading, setConnectionsLoading] = useState(false);
  const [connectionsError, setConnectionsError] = useState("");
  const [connectionsReload, setConnectionsReload] = useState(0);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(user?.user_metadata?.avatar_url ?? null);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const avatarInput = useRef<HTMLInputElement>(null);
  const [gridFilter, setGridFilter] = useState<ProfileGridFilter>("posts");
  const [networkFilter, setNetworkFilter] = useState<"followers" | "following" | "suggested">("followers");
  const [networkSearch, setNetworkSearch] = useState("");
  const [activityStatus, setActivityStatus] = useState<ProfileActivityStatus>("Online");
  const [accentTheme, setAccentTheme] = useState<"violet" | "cyan" | "emerald">("violet");
  const [notificationCount, setNotificationCount] = useState(0);

  useEffect(() => {
    if (!user?.id) { setNotificationCount(0); return; }
    let active = true;
    const refresh = async () => {
      const { count, error } = await (supabase as any).from("notifications").select("id", { count: "exact", head: true }).eq("recipient_id", user.id).is("read_at", null);
      if (active && !error) setNotificationCount(count ?? 0);
    };
    void refresh();
    const channel = supabase.channel("profile-notifications:" + user.id)
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications", filter: "recipient_id=eq." + user.id }, () => { void refresh(); })
      .subscribe();
    return () => { active = false; void supabase.removeChannel(channel); };
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    void (supabase as any).from("profiles").select("settings").eq("id", user.id).maybeSingle()
      .then(({ data, error }: { data: { settings?: Record<string, unknown> } | null; error: unknown }) => {
        if (!active || error) return;
        const theme = data?.settings?.accent_theme;
        const status = data?.settings?.activity_status;
        if (theme === "cyan" || theme === "emerald" || theme === "violet") setAccentTheme(theme);
        if (status === "Online" || status === "Away" || status === "DND" || status === "Invisible") setActivityStatus(status);
      });
    return () => { active = false; };
  }, [user?.id]);

  useEffect(() => {
    if (accentTheme === "violet") delete document.body.dataset.accent;
    else document.body.dataset.accent = accentTheme;
    return () => { delete document.body.dataset.accent; };
  }, [accentTheme]);

  useEffect(() => {
    if (networkFilter !== "suggested" && socialTab !== networkFilter) setSocialTab(networkFilter);
  }, [networkFilter]);

  useEffect(() => {
    if (!userId || (socialTab !== "followers" && socialTab !== "following")) return;
    let active = true;
    void (async () => {
      setConnectionsLoading(true);
      setConnectionsError("");
      try {
        const column = socialTab === "followers" ? "follower_id" : "following_id";
        const relationColumn = socialTab === "followers" ? "following_id" : "follower_id";
        const { data: rows, error: followsError } = await (supabase as any)
          .from("follows")
          .select(column)
          .eq(relationColumn, userId);
        if (followsError) throw followsError;
        const ids = [...new Set((rows ?? []).map((row: Record<string, string>) => row[column]).filter(Boolean))];
        if (!ids.length) {
          if (active) setConnections([]);
          return;
        }
        // Use the safe identity RPC; profile rows are not directly readable to every signed-in user.
        const { data: profiles, error: profilesError } = await (supabase as any)
          .rpc("get_post_author_profiles", { target_user_ids: ids });
        if (profilesError) throw profilesError;
        if (active) setConnections(profiles ?? []);
      } catch (error) {
        console.error(`Could not load ${socialTab}:`, error);
        if (active) {
          setConnections([]);
          setConnectionsError(error instanceof Error ? error.message : "Could not load accounts.");
        }
      } finally {
        if (active) setConnectionsLoading(false);
      }
    })();
    return () => { active = false; };
  }, [socialTab, userId, connectionsReload]);

  useEffect(() => {
    if (ready) setPrivateProfile(Boolean(user?.user_metadata?.private_profile));
  }, [ready, user?.user_metadata?.private_profile]);

  useEffect(() => {
    if (!user) {
      setBioLinks([]);
      return;
    }
    let active = true;
    void (async () => {
      const { data, error } = await (supabase as any)
        .from("profiles")
        .select("bio_links")
        .eq("id", user.id)
        .maybeSingle();
      if (!active) return;
      if (error) {
        console.error("Could not load profile bio links:", error.message);
        return;
      }
      const links = Array.isArray(data?.bio_links) ? data.bio_links : [];
      setBioLinks(links.filter((link: any) =>
        link && typeof link.title === "string" && typeof link.url === "string"
      ).slice(0, 5));
    })();
    return () => {
      active = false;
    };
  }, [user?.id]);

  async function updatePrivacy(nextPrivate: boolean) {
    setPrivateProfile(nextPrivate);
    setSavingPrivacy(true);
    const [{ error: authError }, { error: profileError }] = await Promise.all([
      supabase.auth.updateUser({ data: { private_profile: nextPrivate } }),
      user
        ? (supabase as any).from("profiles").upsert({ id: user.id, private_profile: nextPrivate })
        : Promise.resolve({ error: null }),
    ]);
    setSavingPrivacy(false);
    if (authError || profileError) setPrivateProfile(!nextPrivate);
  }

  function syncProfile(data: Record<string, string>) {
    if (!user) return;
    void Promise.all([
      supabase.auth.updateUser({ data }),
      (supabase as any).from("profiles").upsert({ id: user.id, ...data }),
    ]);
  }
  useEffect(() => {
    setBio(passport.bio);
  }, [passport.bio]);
  useEffect(() => {
    if (!user) return;
    let active = true;
    void (async () => {
      const { data, error } = await (supabase as any)
        .from("profiles")
        .select("avatar_url")
        .eq("id", user.id)
        .maybeSingle();
      if (!active) return;
      if (error) {
        console.error("Could not load profile photo:", error.message);
        return;
      }
      if (data?.avatar_url) setAvatarUrl(data.avatar_url);
    })();
    return () => {
      active = false;
    };
  }, [user?.id]);

  async function uploadAvatar(file: File) {
    if (!user) return;
    setAvatarUploading(true);
    try {
      const extension = file.name.split(".").pop()?.toLowerCase() || "jpg";
      const path = `${user.id}/avatar-${crypto.randomUUID()}.${extension}`;
      const { error: reserveError } = await (supabase as any).rpc("reserve_account_storage", {
        p_provider: "supabase", p_bucket_id: "post-media", p_object_key: path, p_bytes: file.size,
      });
      if (reserveError) throw reserveError;
      const { error: uploadError } = await supabase.storage
        .from("post-media")
        .upload(path, file, { upsert: false, contentType: file.type || "image/jpeg" });
      if (uploadError) {
        await (supabase as any).rpc("release_account_storage_reservation", { p_provider: "supabase", p_bucket_id: "post-media", p_object_key: path });
        throw uploadError;
      }
      const { error: storageCommitError } = await (supabase as any).rpc("complete_account_storage_upload", {
        p_provider: "supabase", p_bucket_id: "post-media", p_object_key: path, p_actual_bytes: file.size,
      });
      if (storageCommitError) {
        await supabase.storage.from("post-media").remove([path]);
        await (supabase as any).rpc("release_account_storage_reservation", { p_provider: "supabase", p_bucket_id: "post-media", p_object_key: path });
        throw storageCommitError;
      }

      const { data } = supabase.storage.from("post-media").getPublicUrl(path);
      const { error: profileError } = await (supabase as any)
        .from("profiles")
        .update({ avatar_url: data.publicUrl })
        .eq("id", user.id);
      if (profileError) throw profileError;

      const oldAvatarMarker = "/storage/v1/object/public/post-media/";
      if (avatarUrl?.includes(oldAvatarMarker)) {
        const oldAvatarPathRaw = avatarUrl.split(oldAvatarMarker)[1]?.split("?")[0] ?? "";
        let oldAvatarPath = oldAvatarPathRaw;
        try { oldAvatarPath = decodeURIComponent(oldAvatarPathRaw); } catch { /* Keep the raw storage path. */ }
        if (oldAvatarPath.startsWith(`${user.id}/avatar-`) && oldAvatarPath !== path) {
          const { error: oldAvatarDeleteError } = await supabase.storage.from("post-media").remove([oldAvatarPath]);
          if (!oldAvatarDeleteError) {
            await (supabase as any).rpc("release_account_storage_object", {
              p_provider: "supabase", p_bucket_id: "post-media", p_object_key: oldAvatarPath,
            });
          }
        }
      }
      setAvatarUrl(data.publicUrl);
      updatePassport({ avatarUrl: data.publicUrl });
      toast.success("Profile photo saved.");
    } catch (error) {
      console.error("Profile photo upload failed:", error);
      toast.error("Could not save your profile photo. Please try again.");
    } finally {
      setAvatarUploading(false);
    }
  }

  async function shareProfile() {
    const shareData = { title: `${passport.name} on NEXORA`, text: `View @${passport.handle} on NEXORA`, url: window.location.href };
    try {
      if (navigator.share) await navigator.share(shareData);
      else {
        await navigator.clipboard.writeText(window.location.href);
        toast.success("Profile link copied");
      }
    } catch (error) {
      if ((error as DOMException).name !== "AbortError") toast.error("Unable to share this profile");
    }
  }

  async function exportProfileJson() {
    if (!user) { toast.error("Sign in to export profile data."); return; }
    const [profileResult, postsResult] = await Promise.all([
      (supabase as any).from("profiles").select("*").eq("id", user.id).maybeSingle(),
      (supabase as any).from("user_media_posts").select("id,caption,content_type,media_type,audience,created_at,view_count,like_count,comment_count,share_count").eq("user_id", user.id).order("created_at", { ascending: false }),
    ]);
    if (profileResult.error || postsResult.error) { toast.error("Profile export could not be prepared."); return; }
    const blob = new Blob([JSON.stringify({ exported_at: new Date().toISOString(), profile: profileResult.data, posts: postsResult.data ?? [] }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "nexora-profile-export.json";
    anchor.click();
    URL.revokeObjectURL(url);
    toast.success("Profile JSON exported.");
  }

  async function updateActivityStatus(value: ProfileActivityStatus) {
    const previous = activityStatus;
    setActivityStatus(value);
    if (!user) { setActivityStatus(previous); toast.error("Sign in to update activity status."); return; }
    const { error: authError } = await supabase.auth.updateUser({ data: { activity_status: value } });
    const saved = await saveHubSetting("activity_status", value);
    if (authError || !saved) {
      setActivityStatus(previous);
      toast.error("Could not update activity status. Your previous setting was restored.");
    }
  }

  async function saveHubSetting(key: string, value: string): Promise<boolean> {
    if (!user) { toast.error("Sign in to update profile settings."); return false; }
    const { data, error: loadError } = await (supabase as any).from("profiles").select("settings").eq("id", user.id).maybeSingle();
    if (loadError) { toast.error("Could not load profile settings."); return false; }
    const { error } = await (supabase as any).from("profiles").upsert({ id: user.id, settings: { ...(data?.settings ?? {}), [key]: value } });
    if (error) { toast.error("Could not save that setting."); return false; }
    return true;
  }

  const identity = (
    <div className="space-y-2">
      <div className="flex min-w-0 items-center gap-3">
        <button type="button" onClick={() => avatarInput.current?.click()} disabled={avatarUploading} aria-label="Change profile photo" className="shrink-0 rounded-full focus-visible:ring-2 focus-visible:ring-teal-300">
          <Avatar name={passport.name} src={avatarUrl} size={84} ring storyUserId={user?.id} />
        </button>
        <input ref={avatarInput} type="file" accept="image/*" className="sr-only" aria-label="Profile picture" onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadAvatar(file); event.target.value = ""; }} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[15px] font-extrabold text-white">{passport.name}</h1>
          <p className="truncate text-[11px] text-slate-400">@{passport.handle.replace(/^@+/, "")}</p>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] text-slate-300">
            <span>{profileCategories.find(([value]) => value === profileCategory)?.[1] ?? "Tech & Software Development"}</span>
            <span className="font-semibold text-teal-300">{(passport.reputation * 100).toLocaleString()} Nex Points</span>
          </div>
        </div>
      </div>
      {bio && <p className="text-xs leading-relaxed text-slate-200">{bio}</p>}
      {bioLinks.length > 0 && <div className="flex flex-wrap gap-1.5">{bioLinks.map((item, index) => {
        let safeUrl = "";
        try { const parsed = new URL(item.url); if (parsed.protocol === "http:" || parsed.protocol === "https:") safeUrl = parsed.href; } catch { safeUrl = ""; }
        return safeUrl ? <a key={index} href={safeUrl} target="_blank" rel="noopener noreferrer" className="rounded-full border border-violet-200/20 bg-white/[0.035] px-2.5 py-1 text-[10px] text-teal-200">{item.title}</a> : null;
      })}</div>}
      <ProfileBadges accountType={accountType} industryTag={profileCategories.find(([value]) => value === profileCategory)?.[1] ?? "Tech & Gaming"} isVerified />
      <div className="flex flex-wrap gap-1.5">
        <Button asChild type="button" size="sm" className="h-8 rounded-lg bg-gradient-to-r from-violet-500 via-indigo-500 to-teal-400 text-[11px] font-bold text-slate-950"><Link to="/profile-settings"><Pencil className="h-3.5 w-3.5" /> Edit</Link></Button>
        <Button type="button" size="sm" variant="outline" className="h-8 rounded-lg border-white/15 bg-white/[0.05] text-[11px] text-white" onClick={() => void shareProfile()}><Share2 className="h-3.5 w-3.5" /> Share</Button>
      </div>
      {user?.id && <ProfileChannelPill profileId={user.id} />}
      {user?.id && accountType === "creator" && <CreatorPaymentActions creatorId={user.id} />}
      {user?.id && accountType !== "creator" && <CreatorPaymentActions creatorId={user.id} showActions={false} />}
    </div>
  );

  const filteredConnections = connections.filter((connection) =>
    [connection.display_name, connection.handle].some((value) => (value ?? "").toLowerCase().includes(networkSearch.trim().toLowerCase()))
  );

  const networkContent = (
    <section className="space-y-3 rounded-2xl border border-violet-300/[0.18] bg-[rgba(24,17,41,.88)] p-3">
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-white/[0.035] p-1">
        {(["followers", "following", "suggested"] as const).map((value) => <button key={value} type="button" onClick={() => { setNetworkFilter(value); if (value !== "suggested") setSocialTab(value); }} className={"rounded-lg px-1 py-2 text-[10px] font-semibold " + (networkFilter === value ? "bg-violet-500/30 text-white" : "text-slate-400")}>{value === "followers" ? "Followers · " + followers : value === "following" ? "Following · " + following : "Suggested"}</button>)}
      </div>
      {networkFilter === "suggested" ? <SuggestedAccounts variant="list" /> : <>
        <input value={networkSearch} onChange={(event) => setNetworkSearch(event.target.value)} placeholder="Search your network…" aria-label="Search network" className="h-10 w-full rounded-xl border border-violet-200/15 bg-[#100b1c]/70 px-3 text-xs text-white outline-none placeholder:text-slate-500 focus:border-teal-300/50" />
        {connectionsLoading ? <p className="py-8 text-center text-xs text-slate-400">Loading {networkFilter}…</p>
          : connectionsError ? <div className="py-6 text-center"><p className="text-xs text-rose-300">Could not load your network.</p><Button type="button" size="sm" variant="outline" className="mt-2" onClick={() => setConnectionsReload((value) => value + 1)}>Try again</Button></div>
          : filteredConnections.map((connection) => <div key={connection.id} className="flex items-center gap-3 border-b border-white/[0.06] py-2 last:border-0">
            <Link to="/u/$userId" reloadDocument params={{ userId: connection.id }} className="shrink-0"><Avatar name={connection.display_name ?? connection.handle} src={connection.avatar_url} size={38} storyUserId={connection.id} /></Link>
            <div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold text-white">{connection.display_name ?? "NEXORA user"}</p><p className="truncate text-[10px] text-slate-400">@{connection.handle ?? connection.id.slice(0, 8)}</p></div>
            <Button asChild size="sm" variant="outline" className="h-7 rounded-lg border-white/15 text-[10px]"><Link to="/u/$userId" reloadDocument params={{ userId: connection.id }}>View</Link></Button>
          </div>)}
        {!connectionsLoading && filteredConnections.length === 0 && <p className="py-8 text-center text-xs text-slate-400">No matching {networkFilter}.</p>}
      </>}
    </section>
  );

  const settingsContent = (
    <section className="space-y-3 rounded-2xl border border-white/[0.08] bg-[rgba(18,19,32,.72)] p-3 text-white">
      <h2 className="text-sm font-bold">Profile controls</h2>
      <label className="block space-y-1.5"><span className="text-xs font-semibold">Account Type</span>
        <select value={accountType} onChange={(event) => { const value = event.target.value as "personal" | "creator" | "business"; setAccountType(value); syncProfile({ account_type: value }); }} className="h-10 w-full rounded-xl border border-violet-200/15 bg-[#181129] px-3 text-xs">
          {accountTypes.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
        </select>
      </label>
      <div className="flex items-center justify-between gap-3 border-t border-violet-200/[0.12] pt-3"><div><p className="text-xs font-semibold">Private profile</p><p className="text-[10px] text-slate-400">Only approved followers can see private posts.</p></div><Switch checked={privateProfile} disabled={savingPrivacy} onCheckedChange={(checked) => void updatePrivacy(checked)} /></div>
      <label className="block space-y-1.5 border-t border-white/[0.07] pt-3"><span className="text-xs font-semibold">Activity Status</span>
        <select value={activityStatus} onChange={(event) => { const next = event.target.value as ProfileActivityStatus; const previous = activityStatus; setActivityStatus(next); void saveHubSetting("activity_status", next).then((saved) => { if (!saved) setActivityStatus(previous); }); }} className="h-10 w-full rounded-xl border border-white/10 bg-[#10111e] px-3 text-xs"><option>Online</option><option>Away</option><option>DND</option><option>Invisible</option></select>
      </label>
      <label className="block space-y-1.5 border-t border-white/[0.07] pt-3"><span className="text-xs font-semibold">Accent Theme</span>
        <select value={accentTheme} onChange={(event) => { const value = event.target.value as "violet" | "cyan" | "emerald"; const previous = accentTheme; setAccentTheme(value); void saveHubSetting("accent_theme", value).then((saved) => { if (!saved) setAccentTheme(previous); }); }} className="h-10 w-full rounded-xl border border-white/10 bg-[#10111e] px-3 text-xs"><option value="violet">Violet / Pink</option><option value="cyan">Cyan / Blue</option><option value="emerald">Emerald / Cyan</option></select>
      </label>
      <div className="grid grid-cols-2 gap-2 border-t border-white/[0.07] pt-3">
        <Button type="button" variant="outline" className="h-10 border-white/15 bg-white/[0.04] text-xs text-white" onClick={() => void exportProfileJson()}><CloudUpload className="h-4 w-4" /> Export JSON</Button>
        <Button type="button" variant="outline" className="h-10 border-rose-400/30 bg-rose-500/10 text-xs text-rose-200" onClick={() => { setAccentTheme("violet"); setGridFilter("posts"); setSocialTab("posts"); setNetworkSearch(""); toast.success("Display preferences reset. Your posts and account data were not deleted."); }}><Trash2 className="h-4 w-4" /> Reset Demo</Button>
      </div>
      <Button asChild type="button" variant="outline" className="w-full justify-start border-white/15 text-xs text-white"><Link to="/settings"><ShieldCheck className="h-4 w-4" /> Full Account & Security Settings</Link></Button>
    </section>
  );

  return (
    <ProfileCommandHub
      identity={identity}
      highlights={user?.id ? <ProfileHighlightsRow profileId={user.id} handle={passport.handle} isOwner /> : undefined}
      postCount={posts.filter((post) => post.creatorId === "me").length}
      followers={followers}
      following={following}
      nexPoints={Math.round(passport.reputation * 100)}
      notificationCount={notificationCount}
      status={activityStatus}
      accentTheme={accentTheme}
      onStatusChange={(value) => void updateActivityStatus(value)}
      gridFilter={gridFilter}
      onGridFilterChange={(value) => { setGridFilter(value); setSocialTab(value); }}
      gridContent={<ProfileMediaExperience tab={gridFilter} />}
      insightsContent={user?.id ? <ProfileOwnerInsights profileId={user.id} followers={followers} /> : <p className="rounded-xl border border-white/10 p-5 text-center text-xs text-slate-400">Sign in to view creator insights.</p>}
      networkContent={networkContent}
      savedContent={<ProfileMediaExperience tab="saved" />}
      settingsContent={settingsContent}
    />
  );
}

type ProfileMediaTab = "posts" | "reels" | "videos" | "collabs" | "saved";

function ProfileMediaExperience({ tab }: { tab: ProfileMediaTab }) {
  const confirm = useNexoraConfirm();
  const navigate = useNavigate();
  const {
    posts,
    saved,
    liked,
    reposted,
    toggleSave,
    toggleLike,
    repost,
    share,
    deletePost,
  } = useApp();

  const { user } = useSession();

  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentCounts, setCommentCounts] = useState<Record<string, number>>({});
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const feedRef = useRef<HTMLDivElement>(null);
  const strictType: StrictFeedType = tab === "reels" ? "reel" : tab === "videos" ? "video" : tab === "collabs" ? "collab" : "post";
  const { items: strictItems, loading: strictLoading, error: strictError, loadMediaUrl, refreshItemUrl } = useStrictMediaItems(strictType, user?.id, tab !== "saved" && Boolean(user?.id));
  const [detailMediaUrl, setDetailMediaUrl] = useState<Record<string, string>>({});
  const [detailOverrides, setDetailOverrides] = useState<Record<string, Record<string, unknown>>>({});
  const [collabAuthors, setCollabAuthors] = useState<Record<string, { handle: string | null; display_name: string | null; avatar_url: string | null; account_type: string | null }>>({});

  const strictIds = useMemo(() => new Set(strictItems.map((item) => item.id)), [strictItems]);
  const ownPostIds = useMemo(
    () => new Set(posts.filter((post) => post.creatorId === "me").map((post) => post.id)),
    [posts],
  );
  const collabAuthorIds = useMemo(
    () => [...new Set(strictItems.map((item) => item.user_id).filter((id): id is string => Boolean(id && id !== user?.id)))].join(","),
    [strictItems, user?.id],
  );

  useEffect(() => {
    let active = true;
    if (!collabAuthorIds) { setCollabAuthors({}); return; }
    void (supabase as any).rpc("get_post_author_profiles", { target_user_ids: collabAuthorIds.split(",") })
      .then(({ data, error }: { data: Array<{ id: string; handle: string | null; display_name: string | null; avatar_url: string | null; account_type?: string | null }> | null; error: unknown }) => {
        if (!active) return;
        if (error) { setCollabAuthors({}); return; }
        setCollabAuthors(Object.fromEntries((data ?? []).map((profile) => [profile.id, { ...profile, account_type: profile.account_type ?? null }])));
      });
    return () => { active = false; };
  }, [collabAuthorIds]);

  const activeItems = useMemo(() => {
    const items = tab === "saved"
      ? posts.filter((post) => saved.has(post.id))
      : [
          ...posts.filter((post) => post.creatorId === "me" && strictIds.has(post.id)),
          ...strictItems.filter((item) => item.user_id && item.user_id !== user?.id && !ownPostIds.has(item.id))
            .map((item): Post => ({
              id: item.id,
              mediaPostId: item.id,
              creatorId: item.user_id ?? "",
              creatorName: collabAuthors[item.user_id ?? ""]?.display_name ?? "NEXORA creator",
              creatorHandle: collabAuthors[item.user_id ?? ""]?.handle ?? undefined,
              creatorAvatarUrl: collabAuthors[item.user_id ?? ""]?.avatar_url ?? null,
              kind: item.content_type === "reel" ? "short" : "post",
              image: item.thumbnailSrc ?? item.mediaSrc,
              mediaType: item.media_type ?? undefined,
              caption: item.caption ?? "",
              tags: [],
              likes: Number(item.like_count ?? 0),
              comments: [],
              shares: Number(item.share_count ?? 0),
              reposts: Number(item.repost_count ?? 0),
              views: Number(item.view_count ?? 0),
              createdAt: item.created_at,
              audience: "public",
            })),
        ];
    const pinState = new Map(strictItems.map((item) => [item.id, Boolean(detailOverrides[item.id]?.is_pinned ?? item.is_pinned)]));
    return sortProfileGridPosts(items.map((post) => ({
      ...post,
      is_pinned: pinState.get(post.id) ?? false,
    })));
  }, [tab, posts, saved, strictIds, strictItems, detailOverrides, user?.id, ownPostIds, collabAuthors]);

  const selectedPost =
    viewerIndex === null ? null : activeItems[viewerIndex] ?? null;
  const selectedStrictPost = selectedPost ? strictItems.find((item) => item.id === selectedPost.id) : null;
  const selectedAuthor = selectedStrictPost?.user_id && selectedStrictPost.user_id !== user?.id ? collabAuthors[selectedStrictPost.user_id] : null;

  useEffect(() => {
    if (!selectedStrictPost) return;
    let active = true;
    void loadMediaUrl(selectedStrictPost).then((url) => {
      if (active && url) setDetailMediaUrl((current) => ({ ...current, [selectedStrictPost.id]: url }));
    });
    return () => { active = false; };
  }, [selectedStrictPost?.id, loadMediaUrl]);

  useEffect(() => {
    if (selectedPost && user?.id && selectedPost.creatorId !== "me") { void recordUserMediaPostView(selectedPost.id, "profile"); void recordUserMediaPostImpression(selectedPost.id, "profile"); }
  }, [selectedPost?.id, user?.id]);

  useEffect(() => {
    if (viewerIndex === null) return;

    const target = feedRef.current?.children[viewerIndex];

    if (target instanceof HTMLElement) {
      target.scrollIntoView({ behavior: "instant", block: "start" });
    }
  }, [viewerIndex]);

  async function confirmAction() {
    const target = activeItems.find((post) => post.id === confirmId);

    if (!target) {
      setConfirmId(null);
      return;
    }

    if (tab === "saved") {
      toggleSave(target.id);
      setConfirmId(null);
      return;
    }

    if (!user || target.creatorId !== "me") {
      toast.error("You can only delete your own content.");
      setConfirmId(null);
      return;
    }

    const success = await deletePost(target.id);

    if (!success) return;

    setConfirmId(null);

    if (activeItems.length <= 1) {
      setViewerIndex(null);
    } else if (viewerIndex !== null) {
      setViewerIndex(Math.min(viewerIndex, activeItems.length - 2));
    }

    toast.success("Content deleted.");
  }

  if (tab === "collabs") return <OwnCollabsGrid />;

  return (
    <>
      {/* Instagram-style grid grows with its content and the page scrolls naturally. */}
      <div className="relative overflow-visible rounded-2xl pr-1">
        {strictLoading ? (
          <div className="flex min-h-32 items-center justify-center py-8 text-sm text-muted-foreground" role="status">Loading {tab}…</div>
        ) : strictError ? (
          <div className="flex min-h-32 items-center justify-center py-8 text-sm text-destructive" role="alert">{strictError}</div>
        ) : activeItems.length === 0 ? (
          <div className="flex min-h-40 flex-col items-center justify-center rounded-2xl border border-dashed p-6 text-center">
            <Grid3X3 className="mb-3 h-8 w-8 text-muted-foreground" />
            <p className="text-sm font-semibold">
              No {tab} yet
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Your {tab} will appear here.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-1.5 pb-5">
            {activeItems.map((post, index) => {
              const isVideo =
                post.kind === "short" ||
                post.kind === "video" ||
                post.mediaType?.startsWith("video/");

              return (
                <div
                  key={post.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setViewerIndex(index)}
                  onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setViewerIndex(index); } }}
                  className="group relative aspect-[4/5] overflow-hidden rounded-xl border border-white/[0.08] bg-[#181129] text-left shadow-sm transition hover:border-teal-300/60"
                  aria-label={`Open ${post.caption || "profile content"}`}
                >
                  {post.image ? (
                    <NexoraMediaThumbnail
                      src={isVideo ? post.thumbnailUrl : post.image}
                      cacheKey={`media-poster:${((isVideo ? post.thumbnailUrl : post.image) || "").split("?")[0]}`}
                      alt={post.caption || "NEXORA post"}
                      fallbackLabel={post.caption || "NEXORA post"}
                      loading="lazy"
                      className="h-full w-full object-cover transition group-hover:scale-105"
                    />
                  ) : (
                    <div className="relative flex h-full items-center justify-center overflow-hidden bg-gradient-to-br from-[#24143e] via-[#161329] to-[#073b3a]">
                      <svg viewBox="0 0 120 150" aria-hidden="true" className="h-full w-full opacity-80">
                        <defs><linearGradient id="nx-profile-art" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#a855f7" /><stop offset="1" stopColor="#2dd4bf" /></linearGradient></defs>
                        <circle cx="92" cy="28" r="38" fill="url(#nx-profile-art)" opacity=".42" />
                        <circle cx="18" cy="125" r="52" fill="#ec4899" opacity=".18" />
                        <path d="M-8 102 C28 42 72 162 132 64 L132 160 L-8 160Z" fill="url(#nx-profile-art)" opacity=".34" />
                        <path d="M18 74 L60 28 L102 74 L60 120Z" fill="none" stroke="#d7fffa" strokeOpacity=".62" strokeWidth="1.5" />
                        <path d="M60 28V120M18 74H102" stroke="white" strokeOpacity=".25" />
                      </svg>
                      <span className="absolute bottom-2 left-2 rounded-md bg-black/45 px-2 py-1 text-[8px] font-black tracking-[.2em] text-white/80">NEXORA</span>
                    </div>
                  )}

                  <div className="absolute inset-0 flex flex-col justify-between bg-gradient-to-t from-black/80 via-transparent to-transparent p-2">


                    <div className="flex items-center justify-between gap-1 text-[10px] font-semibold text-white">
                      <span className="flex items-center gap-1">
                        <Heart className="h-3 w-3" />
                        {post.likes}
                      </span>
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          setViewerIndex(index);
                          setCommentsOpen(true);
                        }}
                        aria-label="Open comments for this content"
                        className="flex items-center gap-1 rounded px-1 hover:bg-white/20"
                      >
                        <MessageCircle className="h-3 w-3" />
                        {commentCounts[post.id] ?? Number(strictItems.find((item) => item.id === post.id)?.comment_count ?? post.comments.length)}
                      </button>
                    </div>

                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Owner profile post detail — same owner-aware viewer as public profiles. */}
      {viewerIndex !== null && selectedPost && selectedStrictPost && user && (
        <div className="fixed inset-0 z-[100] h-[100dvh] overflow-y-auto bg-black text-white">
          <div className="sticky top-0 z-30 flex items-center justify-between border-b border-white/10 bg-black/90 px-4 py-2 backdrop-blur">
            <span className="text-sm font-semibold">Posts</span>
            <button type="button" onClick={() => { setViewerIndex(null); setCommentsOpen(false); }}
              aria-label="Back to profile grid" className="rounded-full bg-violet-300/10 px-4 py-2 text-xs font-semibold">← Back</button>
          </div>
          <ProfilePostDetail
            post={{
              ...selectedStrictPost,
              ...(detailOverrides[selectedStrictPost.id] ?? {}),
              likes: Number(detailOverrides[selectedStrictPost.id]?.likes ?? selectedStrictPost.like_count ?? 0),
              comments: Number(detailOverrides[selectedStrictPost.id]?.comments ?? selectedStrictPost.comment_count ?? 0),
              shares: Number(selectedStrictPost.share_count ?? 0),
              reposts: Number(selectedStrictPost.repost_count ?? 0),
              views: Number(selectedStrictPost.view_count ?? 0),
              mediaSrc: detailMediaUrl[selectedStrictPost.id] ?? selectedStrictPost.mediaSrc,
            }}
            author={{
              handle: selectedAuthor?.handle ?? user.user_metadata?.handle ?? user.email?.split("@")[0] ?? "creator",
              display_name: selectedAuthor?.display_name ?? user.user_metadata?.display_name ?? user.user_metadata?.full_name ?? "NEXORA creator",
              avatar_url: selectedAuthor?.avatar_url ?? user.user_metadata?.avatar_url ?? null,
              account_type: selectedAuthor?.account_type ?? user.user_metadata?.account_type ?? "creator",
            }}
            isOwner={selectedStrictPost.user_id === user.id}
            isFollowing
            onFollow={() => undefined}
            liked={liked.has(selectedStrictPost.id)}
            saved={saved.has(selectedStrictPost.id)}
            reposted={reposted.has(selectedStrictPost.id)}
            onLike={() => toggleLike(selectedStrictPost.id)}
            onComment={() => setCommentsOpen(true)}
            onShare={() => share(selectedStrictPost.id)}
            onSave={() => toggleSave(selectedStrictPost.id)}
            onRepost={() => repost(selectedStrictPost.id)}
            onSettingChange={async (postId, key, value) => {
              if (selectedStrictPost.user_id !== user.id) throw new Error("Only the post owner can change these settings.");
              const { error } = await (supabase as any).from("user_media_posts")
                .update({ [key]: value }).eq("id", postId).eq("user_id", user.id);
              if (error) throw error;
              setDetailOverrides((current) => ({ ...current, [postId]: { ...current[postId], [key]: value } }));
              toast.success("Post setting updated.");
            }}
            onDelete={async (postId) => {
              if (selectedStrictPost.user_id !== user.id) throw new Error("Only the owner can delete this post.");
              if (!(await confirm({ title: "Delete this post permanently?", description: "This permanently removes the post from your profile. This action cannot be undone.", confirmLabel: "Delete post" }))) return;
              const { error } = await (supabase as any).from("user_media_posts")
                .delete().eq("id", postId).eq("user_id", user.id);
              if (error) throw error;
              setViewerIndex(null);
              setCommentsOpen(false);
              toast.success("Post deleted.");
              window.location.reload();
            }}
            onBoost={() => { void navigate({ to: "/promote-content" }); }}
            onInsights={() => { void navigate({ to: "/dashboard", search: { postId: selectedStrictPost.id } }); }}
            onEdit={async (postId, caption) => {
              const { error } = await (supabase as any).from("user_media_posts")
                .update({ caption: caption.trim() }).eq("id", postId).eq("user_id", user.id);
              if (error) throw error;
              setDetailOverrides((current) => ({ ...current, [postId]: { ...current[postId], caption: caption.trim() } }));
            }}
            onAdjustPreview={() => { void navigate({ to: "/create" }); }}
            onPlaybackError={(failedUrl) => void refreshItemUrl(selectedStrictPost, "media", failedUrl)}
          >
            <MediaComments
              postId={selectedStrictPost.id}
              open={commentsOpen}
              variant="sheet"
              onClose={() => setCommentsOpen(false)}
              onCountChange={(count) => setDetailOverrides((current) => ({
                ...current,
                [selectedStrictPost.id]: { ...current[selectedStrictPost.id], comments: count },
              }))}
            />
          </ProfilePostDetail>
        </div>
      )}

      {selectedPost && (
        <MediaComments
          postId={selectedPost.id}
          open={commentsOpen}
          variant="sheet"
          onClose={() => setCommentsOpen(false)}
          onCountChange={(count) => setCommentCounts((current) => ({ ...current, [selectedPost.id]: count }))}
        />
      )}

      {/* Delete / unsave confirmation */}
      {confirmId && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/80 p-4">
          <div className="w-full max-w-sm space-y-4 rounded-2xl border border-violet-300/20 bg-[#181129] p-5 text-white">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold">
                {tab === "saved" ? "Remove saved item?" : "Delete your content?"}
              </h3>

              <button
                type="button"
                onClick={() => setConfirmId(null)}
                aria-label="Cancel"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="text-sm text-slate-300">
              {tab === "saved"
                ? "This removes the item from your Saved collection."
                : "This permanently deletes your own published content."}
            </p>

            <div className="flex gap-2">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => setConfirmId(null)}
              >
                Cancel
              </Button>

              <Button
                variant="destructive"
                className="flex-1"
                onClick={() => void confirmAction()}
              >
                {tab === "saved" ? "Unsave" : "Delete"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
