import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { loadCreatorLearningProgress, mergeCompletedLessonIds, saveCreatorLearningProgress } from "@/lib/creator-learning-progress";
import { Link } from "@tanstack/react-router";
import { ArrowRight, BadgeCheck, BookOpen, Compass, Handshake, HeartHandshake, Lightbulb, ShieldCheck, Sparkles, Target } from "lucide-react";

type Lesson = { id: string; title: string; outcome: string; practice: string; icon: typeof Target; route: "profile" | "explore" | "learn" | "audience" };
const lessons: Lesson[] = [
  { id: "identity", title: "Build a recognisable creator identity", outcome: "Make it obvious who you are, what you make, and why someone should follow.", practice: "Choose one clear creator promise. Align your name, bio, profile image, pinned work and Highlights around it.", icon: BadgeCheck, route: "profile" },
  { id: "story", title: "Turn Stories into a relationship", outcome: "Use short, consistent updates to make your audience feel included between major posts.", practice: "Share a behind-the-scenes moment, ask one specific question, then follow up with the answer or result.", icon: HeartHandshake, route: "profile" },
  { id: "collab", title: "Grow through meaningful collaborations", outcome: "Reach adjacent communities without relying on engagement bait or copied trends.", practice: "Find one creator with a complementary skill or audience. Agree on the idea, each person's contribution and how credit will appear before publishing.", icon: Handshake, route: "explore" },
  { id: "insights", title: "Learn from audience signals", outcome: "Use reach, retention, saves, shares and replies to decide what to test next.", practice: "Compare two recent posts with a similar topic. Keep the stronger opening or format, change one variable, and measure again.", icon: Lightbulb, route: "audience" },
  { id: "ownership", title: "Build an audience relationship you can sustain", outcome: "Turn passing views into voluntary, lasting relationships with your community.", practice: "Invite people to follow, join an opt-in community or membership, and keep a clear promise about what they receive. Never scrape or export private contact details.", icon: ShieldCheck, route: "learn" },
];
const STORAGE_PREFIX = "nexora_creator_growth_path_v1:";
const PROFILE_PROGRESS_KEY = "creator_growth_lab_completed";
const LESSON_IDS = lessons.map((lesson) => lesson.id);
export function CreatorGrowthLab({ userId }: { userId?: string | null }) {
  const [completed, setCompleted] = useState<string[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const storageKey = userId ? STORAGE_PREFIX + userId : null;
  useEffect(() => {
    let active = true;
    setHydrated(false);
    if (!storageKey || !userId) { setCompleted([]); setHydrated(true); return () => { active = false; }; }
    let localProgress: string[] = [];
    try {
      localProgress = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    } catch { localProgress = []; }
    localProgress = mergeCompletedLessonIds(localProgress, [], LESSON_IDS);
    setCompleted(localProgress);
    void loadCreatorLearningProgress(userId, PROFILE_PROGRESS_KEY, LESSON_IDS).then((accountProgress) => {
      if (!active) return;
      const merged = accountProgress ?? mergeCompletedLessonIds(localProgress, [], LESSON_IDS);
      setCompleted(merged);
      setHydrated(true);
      try { localStorage.setItem(storageKey, JSON.stringify(merged)); } catch { /* Account progress remains available. */ }
      if (accountProgress === null && merged.length > 0) {
        void saveCreatorLearningProgress(userId, PROFILE_PROGRESS_KEY, merged).catch((error) => {
          console.error("Could not sync Creator Growth Lab progress:", error);
        });
      }
    }).catch((error) => {
      if (active) {
        console.error("Could not load Creator Growth Lab account progress:", error);
        setHydrated(true);
      }
    });
    return () => { active = false; };
  }, [storageKey, userId]);
  const progress = useMemo(() => Math.round((completed.length / lessons.length) * 100), [completed]);
  const toggle = (id: string) => {
    setCompleted((current) => {
      const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
      if (storageKey) { try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Keep progress for this session. */ } }
      if (userId) void saveCreatorLearningProgress(userId, PROFILE_PROGRESS_KEY, next).catch((error) => {
        console.error("Could not sync Creator Growth Lab progress:", error);
        toast.error("Progress is saved on this device, but account sync failed.");
      });
      return next;
    });
  };
  const destination = (route: Lesson["route"]) => {
    if (route === "profile") return <Link to="/profile" className="inline-flex items-center gap-1 text-[10px] font-semibold text-cyan-200">Review your profile <ArrowRight className="h-3 w-3" /></Link>;
    if (route === "explore") return <Link to="/explore" search={{ category: "Collabs", post: "" }} className="inline-flex items-center gap-1 text-[10px] font-semibold text-cyan-200">Discover collaborators <ArrowRight className="h-3 w-3" /></Link>;
    if (route === "audience") return <Link to="/dashboard" search={{ tab: "Audience", postId: "" }} className="inline-flex items-center gap-1 text-[10px] font-semibold text-cyan-200">Review audience insights <ArrowRight className="h-3 w-3" /></Link>;
    return <Link to="/learn" className="inline-flex items-center gap-1 text-[10px] font-semibold text-cyan-200">Open Creator Academy <ArrowRight className="h-3 w-3" /></Link>;
  };
  return <section aria-label="Creator growth learning path" className="rounded-2xl border border-violet-300/15 bg-gradient-to-br from-[#1a1728] via-[#14141b] to-[#101820] p-3.5">
    <div className="flex items-start justify-between gap-3"><div className="flex min-w-0 items-start gap-2.5"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-violet-300/20 bg-violet-400/10 text-violet-200"><BookOpen className="h-4 w-4" /></span><div><h2 className="text-sm font-semibold">Creator Growth Lab</h2><p className="mt-1 text-[10px] text-white/45">A practical path from creator identity to audience ownership.</p></div></div><span className="shrink-0 rounded-full border border-white/10 px-2 py-1 text-[9px] font-semibold tabular-nums text-cyan-200">{completed.length}/{lessons.length}</span></div>
    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-label="Creator Growth Lab progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-cyan-300 transition-all" style={{ width: progress + "%" }} /></div>
    <div className="mt-3 space-y-2">{lessons.map((lesson, index) => { const Icon = lesson.icon; const done = completed.includes(lesson.id); return <article key={lesson.id} className="rounded-xl border border-white/[0.07] bg-black/15 p-3"><div className="flex items-start gap-2.5"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white/[0.05] text-cyan-200"><Icon className="h-4 w-4" /></span><div className="min-w-0 flex-1"><div className="flex items-start justify-between gap-2"><h3 className="text-xs font-semibold text-white/90">{index + 1}. {lesson.title}</h3><button type="button" aria-pressed={done} disabled={!hydrated} onClick={() => toggle(lesson.id)} className={"shrink-0 rounded-full border px-2 py-1 text-[9px] font-semibold " + (done ? "border-emerald-300/30 bg-emerald-300/10 text-emerald-200" : "border-white/15 text-white/55")}>{done ? "Completed" : "Mark done"}</button></div><p className="mt-1 text-[10px] leading-relaxed text-white/55">{lesson.outcome}</p><p className="mt-2 text-[10px] leading-relaxed text-white/75"><span className="font-semibold text-violet-200">Try this:</span> {lesson.practice}</p><div className="mt-2">{destination(lesson.route)}</div></div></div></article>; })}</div>
    <p className="mt-3 flex items-start gap-2 text-[9px] leading-relaxed text-white/35"><Sparkles className="mt-0.5 h-3 w-3 shrink-0" />Progress syncs to your account across devices and keeps a local copy. Lessons are guidance, not guarantees of reach or earnings.</p>
    <Link to="/learn" className="mt-3 flex items-center justify-center gap-2 rounded-xl border border-violet-300/20 bg-violet-400/10 px-3 py-2.5 text-xs font-semibold text-violet-100">Explore all Academy learning <Compass className="h-3.5 w-3.5" /></Link>
  </section>;
}
