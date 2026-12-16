import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Eye, Heart, Plus, Send, Trash2, Volume2, VolumeX, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";
import { fetchStoryTray, markStoryViewed, sendStoryReply, type StoryGroup } from "@/lib/story-service";
import { StoryStickerViewer } from "@/components/nexora/story-editor/StoryStickerViewer";
import type { StoryEditorState } from "@/lib/story-editor";

function storyFilterStyle(editor?: StoryEditorState | null): string | undefined {
  if (!editor) return undefined;
  const presets: Record<StoryEditorState["filter"], string> = {
    original: "",
    warm: "sepia(.28) saturate(1.15)",
    cool: "hue-rotate(12deg) saturate(.9)",
    mono: "grayscale(1)",
    vivid: "saturate(1.45) contrast(1.08)",
    fade: "contrast(.88) brightness(1.08) saturate(.8)",
  };
  const adjustments = editor.adjustments ?? { brightness: 0, contrast: 0, warmth: 0, saturation: 0 };
  const filter = editor.filter ?? "original";
  const adjustmentStyle = `brightness(${100 + adjustments.brightness}%) contrast(${100 + adjustments.contrast}%) saturate(${100 + adjustments.saturation}%) sepia(${Math.max(0, adjustments.warmth) / 100})`;
  return [presets[filter], adjustmentStyle].filter(Boolean).join(" ");
}

function ago(value: string) {
  const minutes = Math.max(1, Math.floor((Date.now() - new Date(value).getTime()) / 60000));
  return minutes < 60 ? minutes + "m" : Math.floor(minutes / 60) + "h";
}

export function NexoraStories({ showTray = true }: { showTray?: boolean }) {
  const { user } = useSession();
  const navigate = useNavigate();
  const [groups, setGroups] = useState<StoryGroup[]>([]);
  const [activeGroup, setActiveGroup] = useState(-1);
  const [slide, setSlide] = useState(0);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(true);
  const [reply, setReply] = useState("");
  const [viewers, setViewers] = useState<{ handle: string; avatar_url: string | null; viewed_at: string }[]>([]);
  const [showViewers, setShowViewers] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const musicRef = useRef<HTMLAudioElement>(null);
  const [musicUrl, setMusicUrl] = useState<string | null>(null);
  const pointerStart = useRef(0);
  const group = groups[activeGroup];
  const story = group?.stories[slide];
  const ownGroupIndex = groups.findIndex((item) => item.isOwn);
  const ownGroup = ownGroupIndex >= 0 ? groups[ownGroupIndex] : null;

  const refresh = useCallback(async () => {
    if (!user?.id) { setGroups([]); return []; }
    try { const next = await fetchStoryTray(supabase, user.id); setGroups(next); return next; }
    catch (error) { console.warn("Stories could not be loaded:", error); return []; }
  }, [user?.id]);

  useEffect(() => { void refresh(); }, [refresh]);

  useEffect(() => {
    const openRequestedStory = async (event: Event) => {
      const userId = (event as CustomEvent<{ userId?: string }>).detail?.userId;
      if (!userId) return;
      const nextGroups = await refresh();
      const index = nextGroups.findIndex((item) => item.user.id === userId);
      if (index < 0) { toast.info("This Story is no longer available."); return; }
      const targetGroup = nextGroups[index];
      const firstUnseen = targetGroup.stories.findIndex((item) => !item.isSeen);
      setActiveGroup(index); setSlide(firstUnseen >= 0 ? firstUnseen : 0);
      setProgress(0); setPaused(false); setShowViewers(false);
    };
    window.addEventListener("nexora:open-story", openRequestedStory);
    return () => window.removeEventListener("nexora:open-story", openRequestedStory);
  }, [refresh]);

  const close = useCallback(() => {
    setActiveGroup(-1); setShowViewers(false); setPaused(false); setReply("");
    void refresh();
  }, [refresh]);

  const openGroup = (index: number) => {
    const firstUnseen = groups[index]?.stories.findIndex((item) => !item.isSeen) ?? -1;
    setActiveGroup(index); setSlide(firstUnseen >= 0 ? firstUnseen : 0);
    setProgress(0); setPaused(false); setShowViewers(false);
  };

  const next = useCallback(() => {
    if (!group) return;
    if (slide < group.stories.length - 1) { setSlide((n) => n + 1); setProgress(0); return; }
    if (activeGroup < groups.length - 1) {
      const nextGroup = groups[activeGroup + 1];
      const first = nextGroup.stories.findIndex((item) => !item.isSeen);
      setActiveGroup((n) => n + 1); setSlide(first >= 0 ? first : 0); setProgress(0); return;
    }
    close();
  }, [group, slide, activeGroup, groups, close]);

  const previous = () => {
    if (slide > 0) { setSlide((n) => n - 1); setProgress(0); }
    else if (activeGroup > 0) {
      const prev = groups[activeGroup - 1];
      setActiveGroup((n) => n - 1); setSlide(Math.max(0, prev.stories.length - 1)); setProgress(0);
    } else setProgress(0);
  };

  useEffect(() => {
    if (!story || !user?.id || group?.isOwn) return;
    setProgress(0);
    void markStoryViewed(supabase, story.id, user.id).then(() => {
      setGroups((old) => old.map((g) => ({ ...g, stories: g.stories.map((s) => s.id === story.id ? { ...s, isSeen: true } : s), hasUnseen: g.stories.some((s) => s.id !== story.id && !s.isSeen) })));
    }).catch((error) => console.warn("Story view was not recorded:", error));
  }, [story?.id, user?.id, group?.isOwn]);

  useEffect(() => {
    if (!story || story.media_type === "video" || paused || showViewers) return;
    const started = performance.now() - (progress / 100) * story.duration_ms;
    let frame = 0;
    const tick = (now: number) => {
      const value = Math.min(100, ((now - started) / story.duration_ms) * 100);
      setProgress(value);
      if (value >= 100) next();
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [story?.id, story?.duration_ms, story?.media_type, paused, showViewers, next]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (paused || showViewers) video.pause();
    else void video.play().catch(() => undefined);
  }, [paused, showViewers, story?.id]);

  useEffect(() => {
    const trackId = story?.editor_state?.music?.trackId;
    let active = true;
    setMusicUrl(null);
    if (!trackId) return () => { active = false; };
    const loadMusic = async () => {
      const { data: track, error } = await (supabase as any)
        .from("creator_music_tracks")
        .select("storage_key")
        .eq("id", trackId)
        .maybeSingle();
      if (error || !track?.storage_key) return;
      const { data: signed, error: signedError } = await supabase.storage
        .from("creator-music")
        .createSignedUrl(track.storage_key, 60 * 60);
      if (!signedError && active) setMusicUrl(signed.signedUrl);
    };
    void loadMusic();
    return () => { active = false; };
  }, [story?.id, story?.editor_state?.music?.trackId]);

  useEffect(() => {
    const audio = musicRef.current;
    if (!audio || !story?.editor_state?.music) return;
    audio.volume = story.editor_state.music.volume;
    if (paused || showViewers) audio.pause();
    else void audio.play().catch(() => undefined);
  }, [paused, showViewers, story?.id, musicUrl, story?.editor_state?.music?.volume]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.volume = story?.editor_state?.originalAudioVolume ?? 1;
      videoRef.current.muted = muted;
    }
  }, [muted, story?.id, story?.editor_state?.originalAudioVolume]);

  const openViewers = async () => {
    if (!story || !group?.isOwn) return;
    const { data, error } = await (supabase as any).rpc("get_story_viewers", { p_story_id: story.id });
    if (error) { toast.error("Could not load Story viewers."); return; }
    setViewers((data ?? []).map((row: any) => ({ handle: row.handle ?? "NEXORA user", avatar_url: row.avatar_url ?? null, viewed_at: row.viewed_at })));
    setShowViewers(true); setPaused(true);
  };

  const removeStory = async () => {
    if (!story || !group?.isOwn) return;
    const { error } = await (supabase as any).from("stories").delete().eq("id", story.id).eq("user_id", user?.id);
    if (error) { toast.error("Could not delete this Story: " + error.message); return; }
    toast.success("Story deleted.");
    const remaining = group.stories.filter((item) => item.id !== story.id);
    setGroups((old) => old.map((item, index) => index === activeGroup ? { ...item, stories: remaining } : item).filter((item) => item.stories.length));
    if (!remaining.length) close();
    else setSlide(Math.min(slide, remaining.length - 1));
  };

  const sendReply = async (event: FormEvent) => {
    event.preventDefault();
    if (!story || !user?.id || !reply.trim()) return;
    try { await sendStoryReply(supabase, story, user.id, reply); setReply(""); setPaused(false); toast.success("Reply sent."); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Could not send reply."); }
  };

  if (!user?.id) return null;
  return <>
    {showTray && <section aria-label="Stories" className="-mx-4 mb-5 border-b border-border/70 px-4 pb-3">
      <div className="no-scrollbar flex gap-3 overflow-x-auto">
        <div className="relative w-[68px] shrink-0">
          <button type="button" onClick={() => ownGroup ? openGroup(ownGroupIndex) : navigate({ to: "/stories/create" })} className="flex w-full flex-col items-center gap-1.5">
            <span className={"grid h-[68px] w-[68px] place-items-center rounded-full p-[2.5px] " + (ownGroup ? ownGroup.hasUnseen ? "bg-gradient-to-tr from-amber-400 via-pink-500 to-violet-600" : "bg-muted-foreground/40" : "border-2 border-dashed border-primary/70 bg-muted")}>
              {ownGroup?.user.avatar_url ? <img src={ownGroup.user.avatar_url} alt="" className="h-full w-full rounded-full border-[2.5px] border-background object-cover" /> : <span className="grid h-full w-full place-items-center rounded-full border-[2.5px] border-background bg-muted text-xl font-bold">{String(user.user_metadata?.full_name ?? user.email ?? "Y").slice(0,1).toUpperCase()}</span>}
            </span><span className="max-w-[68px] truncate text-[11px]">Your story</span>
          </button>
          <button type="button" onClick={() => navigate({ to: "/stories/create" })} aria-label="Add to your Story" className="absolute bottom-5 right-0 grid h-6 w-6 place-items-center rounded-full border-2 border-background bg-primary text-primary-foreground"><Plus className="h-3.5 w-3.5" /></button>
        </div>
        {groups.filter((item) => !item.isOwn).map((item) => {
          const index = groups.indexOf(item);
          return <button key={item.user.id} type="button" onClick={() => openGroup(index)} className="flex w-[68px] shrink-0 flex-col items-center gap-1.5">
            <span className={"h-[68px] w-[68px] rounded-full p-[2.5px] " + (item.hasUnseen ? "bg-gradient-to-tr from-amber-400 via-pink-500 to-violet-600" : "bg-muted-foreground/40")}>
              <img src={item.user.avatar_url ?? ""} alt="" className="h-full w-full rounded-full border-[2.5px] border-background object-cover" />
            </span><span className={"max-w-[68px] truncate text-[11px] " + (item.hasUnseen ? "font-semibold" : "text-muted-foreground")}>{item.user.handle}</span>
          </button>;
        })}

      </div>
    </section>}

    {story && group && <div className="fixed inset-0 z-[140] flex items-center justify-center bg-black text-white" role="dialog" aria-modal="true" aria-label="Story viewer">
      <div className="relative flex h-[100dvh] w-full max-w-lg flex-col overflow-hidden bg-black sm:h-[min(92dvh,850px)] sm:rounded-2xl">
        <div className={"absolute inset-x-0 top-0 z-20 bg-gradient-to-b from-black/80 to-transparent px-3 pb-5 pt-3 " + (paused ? "opacity-0" : "")}>
          <div className="mb-3 flex gap-1">{group.stories.map((item, index) => <div key={item.id} className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/35"><div className="h-full bg-white" style={{ width: index < slide ? "100%" : index === slide ? progress + "%" : "0%" }} /></div>)}</div>
          <div className="flex items-center gap-2"><a href={`/profile?handle=${encodeURIComponent(group.user.handle.replace(/^@/, ""))}`} onClick={(event) => event.stopPropagation()} aria-label={`Open ${group.user.handle} profile`} title={`View ${group.user.handle} profile`} className="shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-black"><img src={group.user.avatar_url ?? ""} alt="" className="h-8 w-8 rounded-full object-cover" /></a><span className="text-xs font-semibold">{group.user.handle}</span><span className="text-xs text-white/70">{ago(story.created_at)}</span><span className="flex-1" />
            {story.media_type === "video" && <button type="button" onClick={() => setMuted((v) => !v)} aria-label={muted ? "Unmute video" : "Mute video"}>{muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}</button>}
            <button type="button" onClick={close} aria-label="Close Stories"><X className="h-6 w-6" /></button>
          </div>
        </div>
        <div className="relative flex min-h-0 flex-1 items-center justify-center" onPointerDown={() => { pointerStart.current = Date.now(); setPaused(true); }} onPointerUp={() => setPaused(false)} onPointerCancel={() => setPaused(false)} onClick={(event) => { if (Date.now() - pointerStart.current > 250) return; const rect = event.currentTarget.getBoundingClientRect(); if (event.clientX - rect.left < rect.width * .3) previous(); else next(); }}>
          {story.media_type === "video" ? <video key={story.id} ref={videoRef} src={story.media_url} autoPlay playsInline muted={muted} style={{ filter: storyFilterStyle(story.editor_state) }} onTimeUpdate={(event) => { const video = event.currentTarget; if (video.duration) setProgress(video.currentTime / video.duration * 100); }} onEnded={next} className="h-full w-full object-contain" /> : <img src={story.media_url} alt={story.caption ?? "Story"} className="h-full w-full object-contain" style={{ filter: storyFilterStyle(story.editor_state) }} />}
          {story.editor_state?.overlays?.map((overlay) => {
            const className = `absolute max-w-[85%] rounded-lg px-3 py-2 text-center text-xl ${overlay.font === "classic" ? "font-serif" : overlay.font === "typewriter" ? "font-mono" : overlay.font === "modern" ? "font-sans" : "font-black"}`;
            const style = { left: `${overlay.x * 100}%`, top: `${overlay.y * 100}%`, color: overlay.color ?? "#ffffff", background: overlay.background ?? "rgba(0,0,0,.4)", transform: `translate(-50%, -50%) rotate(${overlay.rotation}deg) scale(${overlay.scale})` };
            return overlay.type === "mention"
              ? <a key={overlay.id} href={`/profile?handle=${encodeURIComponent(overlay.text.replace(/^@/, ""))}`} onClick={(event) => event.stopPropagation()} className={className + " cursor-pointer underline"} style={style}>{overlay.text}</a>
              : <span key={overlay.id} className={className + " pointer-events-none"} style={style}>{overlay.text}</span>;
          })}
          {story.editor_state?.music && musicUrl && <audio key={story.id} ref={musicRef} src={musicUrl} preload="auto" onLoadedMetadata={(event) => { event.currentTarget.currentTime = story.editor_state?.music?.startMs ? story.editor_state.music.startMs / 1000 : 0; event.currentTarget.volume = story.editor_state?.music?.volume ?? 0.8; }} onTimeUpdate={(event) => { const audio = event.currentTarget; const music = story.editor_state?.music; if (music && audio.currentTime >= Math.min((music.startMs + music.durationMs) / 1000, audio.duration)) { audio.currentTime = Math.min(music.startMs / 1000, Math.max(0, audio.duration - 0.5)); void audio.play().catch(() => undefined); } }} onEnded={(event) => { const audio = event.currentTarget; const music = story.editor_state?.music; if (music) { audio.currentTime = Math.min(music.startMs / 1000, Math.max(0, audio.duration - 0.5)); void audio.play().catch(() => undefined); } }} className="hidden" />}
          <StoryStickerViewer key={story.id} storyId={story.id} ownerId={story.user_id} viewerId={user.id} />
          {story.caption && <p className="pointer-events-none absolute bottom-24 mx-5 rounded-xl bg-black/50 px-3 py-2 text-center text-sm">{story.caption}</p>}
        </div>
        <div className={"absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/85 to-transparent px-4 pb-5 pt-8 " + (paused ? "opacity-0" : "")}>
          {group.isOwn ? <div className="flex items-center justify-between"><button type="button" onClick={() => void openViewers()} className="flex items-center gap-2 rounded-full bg-white/15 px-4 py-2 text-xs"><Eye className="h-4 w-4" /> Viewers</button><button type="button" onClick={() => void removeStory()} aria-label="Delete Story" className="rounded-full bg-white/15 p-2 text-rose-300"><Trash2 className="h-4 w-4" /></button></div> :
            <form onSubmit={sendReply} className="flex items-center gap-2"><input value={reply} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)} onChange={(event) => setReply(event.target.value)} maxLength={1000} placeholder={"Reply to " + group.user.handle + "..."} className="min-w-0 flex-1 rounded-full border border-white/50 bg-black/30 px-4 py-2.5 text-sm text-white outline-none placeholder:text-white/70" /><button type="button" onClick={() => { if (story && user?.id) void sendStoryReply(supabase, story, user.id, "❤️").then(() => toast.success("Heart reaction sent.")).catch(() => toast.error("Could not send reaction.")); }} aria-label="Heart reaction" className="p-1"><Heart className="h-6 w-6" /></button><button type="submit" disabled={!reply.trim()} aria-label="Send reply" className="p-1 text-violet-300 disabled:opacity-40"><Send className="h-5 w-5" /></button></form>}
        </div>
        {showViewers && <div className="absolute inset-0 z-40 flex items-end bg-black/50" onClick={() => { setShowViewers(false); setPaused(false); }}><section className="max-h-[65%] w-full overflow-y-auto rounded-t-2xl bg-zinc-950 p-4" onClick={(event) => event.stopPropagation()}><div className="mb-3 flex items-center justify-between"><h3 className="font-semibold">Seen by {viewers.length}</h3><button type="button" onClick={() => { setShowViewers(false); setPaused(false); }} aria-label="Close viewers"><X className="h-5 w-5" /></button></div>{viewers.map((viewer, index) => <div key={viewer.handle + index} className="flex items-center gap-3 border-b border-white/10 py-2"><img src={viewer.avatar_url ?? ""} alt="" className="h-9 w-9 rounded-full bg-zinc-800 object-cover" /><span className="text-sm">{viewer.handle}</span><span className="ml-auto text-xs text-white/50">{ago(viewer.viewed_at)}</span></div>)}</section></div>}
      </div>
    </div>}
  </>;
}
