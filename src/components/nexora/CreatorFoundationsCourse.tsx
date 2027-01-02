import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { loadCreatorLearningProgress, mergeCompletedLessonIds, saveCreatorLearningProgress } from "@/lib/creator-learning-progress";
import { Award, BookOpen, CheckCircle2, ChevronDown, CirclePlay, Compass, Lightbulb, LockKeyhole, Target } from "lucide-react";

type Module = { id: string; title: string; time: string; objective: string; lesson: string[]; exercise: string; question: string; answers: string[]; correct: number; explanation: string };

const modules: Module[] = [
  { id: "identity", title: "Creator identity and positioning", time: "12 min", objective: "Make your profile instantly explain who you help, what you create and why your work is worth following.", lesson: ["Choose one audience and one clear promise. A focused profile is easier to remember than a list of unrelated topics.", "Use a recognisable profile image, a concise bio, a consistent visual language and three strong pieces of work that prove your promise.", "Make your profile links purposeful: send visitors to one useful destination such as a portfolio, shop, membership or contact page.", "Review your public profile as a first-time visitor. Remove stale links and claims you cannot substantiate."], exercise: "Write a one-sentence creator promise: “I help [audience] achieve [outcome] through [format or skill].” Then update your bio and choose one piece of work that demonstrates it.", question: "What should a strong creator profile communicate first?", answers: ["Every topic the creator has ever posted", "Who the creator serves and the value they provide", "Only the creator’s follower count"], correct: 1, explanation: "A clear audience and value promise helps visitors decide whether to follow." },
  { id: "strategy", title: "Build a repeatable content system", time: "15 min", objective: "Create a sustainable publishing rhythm instead of relying on random bursts of inspiration.", lesson: ["Choose three content pillars that support your creator promise: teach, demonstrate and connect are useful starting points.", "Build repeatable series. A recurring format lowers planning effort and gives your audience a reason to return.", "Plan a realistic cadence around the time you can sustain. Consistency is a system, not daily pressure.", "Use a simple brief for each post: audience need, one takeaway, opening hook, proof, and one useful next step."], exercise: "Draft three series names and outline two posts for each. Schedule a cadence you can maintain for four weeks.", question: "Which planning habit is most likely to create sustainable consistency?", answers: ["Publishing as often as possible regardless of quality", "Copying every trend immediately", "Using repeatable pillars and a realistic cadence"], correct: 2, explanation: "Repeatable formats and a sustainable schedule reduce decision fatigue while keeping quality intentional." },
  { id: "story", title: "Stories and audience connection", time: "12 min", objective: "Use Stories to create two-way relationships, not just one-way announcements.", lesson: ["Use a sequence: context, moment, interaction, and follow-up. A poll or question should lead to a meaningful response.", "Ask specific, easy-to-answer questions. “Which topic should I explain next?” is more actionable than “Thoughts?”.", "Close the loop. Share what you learned from responses and explain what you will do next.", "Respect boundaries. Do not pressure people to reveal personal information or move conversations off-platform."], exercise: "Plan a three-frame Story: show a work-in-progress, ask a focused poll, then promise a follow-up with the result.", question: "What turns a Story sticker into a relationship-building tool?", answers: ["Collecting responses and never acknowledging them", "Following up and showing how audience input informed the next step", "Asking for sensitive personal details"], correct: 1, explanation: "Closing the loop shows people their participation matters and builds trust." },
  { id: "discovery", title: "Discovery and original content", time: "15 min", objective: "Improve the chance that relevant people understand and discover original work.", lesson: ["Lead with the viewer’s problem, question or curiosity. The first seconds should make the value clear.", "Use accurate captions, descriptive titles and a small number of relevant topics. Avoid misleading metadata.", "Prioritise original examples, demonstrations, commentary and credited sources over copied clips.", "Study saves, shares, meaningful comments and retention alongside views. A large view count alone does not prove audience value.", "Test one variable at a time: opening, length, format or topic. Keep what works for the intended audience."], exercise: "Take one recent post and rewrite its opening so the audience and promised takeaway are clear in the first sentence. Add an accurate caption and topic tags.", question: "Which signal is most useful when judging whether educational content helped viewers?", answers: ["Views alone", "A combination of retention, saves, shares and relevant replies", "The number of hashtags"], correct: 1, explanation: "Multiple signals give a more balanced view of usefulness than raw reach alone." },
  { id: "collaboration", title: "Collaboration with clear credit", time: "12 min", objective: "Work with complementary creators in ways that benefit both audiences and protect trust.", lesson: ["Look for complementary skills, values and audience needs—not just the largest follower count.", "Agree on the idea, responsibilities, approvals, deadlines, usage rights and how each person will be credited before production.", "Make the audience benefit obvious. A collaboration should add expertise, perspective or entertainment neither creator could deliver as well alone.", "Use platform collaboration invitations where available and confirm every participant accepts the final published work."], exercise: "Write a short collaboration brief with the audience problem, shared concept, each creator’s contribution, deadline and credit line.", question: "What should creators agree before producing a joint post?", answers: ["Only who gets the most likes", "Roles, approvals, rights, deadlines and credit", "Nothing; expectations can be settled after publishing"], correct: 1, explanation: "Clear expectations prevent disputes and make the partnership fair and transparent." },
  { id: "analytics", title: "Analytics and audience attribution", time: "15 min", objective: "Turn trustworthy performance data into experiments without overstating what the metrics mean.", lesson: ["Separate reach (distinct accounts reached) from impressions (displays). They answer different questions.", "Compare similar content over the same time window. Account for format, topic and publishing age before drawing conclusions.", "Use traffic sources to understand discovery surfaces, but remember unattributed activity and signed-in-only measurements can leave gaps.", "Treat completion and replay rates as directional signals. They are not a full second-by-second retention curve.", "Export aggregate reports for your own analysis. Keep viewer identities and private contact details private."], exercise: "Choose two comparable posts. Record reach, impressions, average watch, completion, saves and shares. Write one hypothesis and one controlled change for the next post.", question: "What is the safest way to use creator analytics?", answers: ["Treat every metric as a guaranteed prediction", "Compare like with like, state data limitations and test one change", "Assume unattributed views never happened"], correct: 1, explanation: "Careful comparisons and transparent limitations keep experiments useful and honest." },
  { id: "ownership", title: "Audience ownership and sustainable income", time: "15 min", objective: "Build voluntary audience relationships and monetisation around clear value and trust.", lesson: ["Followers are platform relationships, not a private contact list. Never scrape or export viewer identities.", "Offer opt-in ways to deepen the relationship: a community, newsletter signup, membership or storefront with a clear benefit.", "Make pricing, renewal, cancellation, deliverables, sponsorships and refund terms understandable before people pay.", "Diversify income carefully: products, services, memberships, tips and brand partnerships should fit your audience and capacity.", "Disclose paid partnerships and keep editorial recommendations honest. Do not promise outcomes you cannot guarantee."], exercise: "Design one opt-in offer: name the audience, benefit, delivery cadence, price (if any), cancellation path and the promise you can reliably fulfil.", question: "What makes an audience relationship genuinely portable and sustainable?", answers: ["Secretly collecting followers’ contact details", "Offering transparent, voluntary ways to stay connected and receive value", "Making access difficult to cancel"], correct: 1, explanation: "Consent, transparency and dependable value build durable relationships without violating privacy." },
];

const keyFor = (userId?: string | null) => "nexora_creator_foundations_v1:" + (userId || "guest");
const PROFILE_PROGRESS_KEY = "creator_foundations_completed";
const MODULE_IDS = modules.map((module) => module.id);

export function CreatorFoundationsCourse({ userId }: { userId?: string | null }) {
  const [completed, setCompleted] = useState<string[]>([]);
  const [open, setOpen] = useState("identity");
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [checked, setChecked] = useState<string[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const storageKey = keyFor(userId);

  useEffect(() => {
    let active = true;
    setHydrated(false);
    let localProgress: string[] = [];
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "{}");
      localProgress = mergeCompletedLessonIds(saved.completed, [], MODULE_IDS);
    } catch { localProgress = []; }
    setCompleted(localProgress);
    if (!userId) {
      setHydrated(true);
      return () => { active = false; };
    }
    void loadCreatorLearningProgress(userId, PROFILE_PROGRESS_KEY, MODULE_IDS).then((accountProgress) => {
      if (!active) return;
      const merged = mergeCompletedLessonIds(localProgress, accountProgress ?? [], MODULE_IDS);
      setCompleted(merged);
      try { localStorage.setItem(storageKey, JSON.stringify({ completed: merged, updatedAt: new Date().toISOString() })); } catch { /* Account progress remains available. */ }
      setHydrated(true);
      if (accountProgress === null && merged.length > 0) {
        void saveCreatorLearningProgress(userId, PROFILE_PROGRESS_KEY, merged).catch((error) => {
          console.error("Could not sync Creator Foundations progress:", error);
          toast.error("Course progress is available here, but account sync failed.");
        });
      }
    }).catch((error) => {
      if (!active) return;
      console.error("Could not load Creator Foundations account progress:", error);
      setHydrated(true);
    });
    return () => { active = false; };
  }, [storageKey, userId]);

  const progress = useMemo(() => Math.round(completed.length / modules.length * 100), [completed]);
  function persist(next: string[]) {
    setCompleted(next);
    try { localStorage.setItem(storageKey, JSON.stringify({ completed: next, updatedAt: new Date().toISOString() })); } catch { /* Progress remains available in this session. */ }
    if (userId) void saveCreatorLearningProgress(userId, PROFILE_PROGRESS_KEY, next).catch((error) => {
      console.error("Could not sync Creator Foundations progress:", error);
      toast.error("Course progress is saved on this device, but account sync failed.");
    });
  }
  function check(module: Module) {
    if (answers[module.id] === module.correct) setChecked((current) => current.includes(module.id) ? current : [...current, module.id]);
    else setChecked((current) => current.filter((id) => id !== module.id));
  }
  return <section aria-label="Nexora Creator Foundations course" className="overflow-hidden rounded-3xl border border-violet-300/20 bg-gradient-to-br from-[#171426] via-card to-[#101820]">
    <div className="relative overflow-hidden border-b border-white/10 p-5 sm:p-6"><div className="absolute -right-12 -top-16 h-48 w-48 rounded-full bg-violet-500/15 blur-3xl" /><div className="relative flex items-start gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-violet-300/25 bg-violet-400/10 text-violet-200"><BookOpen className="h-5 w-5" /></span><div className="min-w-0 flex-1"><p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-violet-200">Nexora original curriculum · Free</p><h2 className="mt-1 text-xl font-bold sm:text-2xl">Creator Foundations</h2><p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">A practical course from creator identity to sustainable audience relationships. Seven modules, real exercises and knowledge checks.</p></div><span className="hidden rounded-full border border-white/10 px-2.5 py-1 text-[10px] text-white/65 sm:inline-flex">~96 min</span></div>
      <div className="relative mt-4"><div className="flex items-center justify-between text-[10px] text-white/55"><span>Course progress</span><span className="tabular-nums">{hydrated ? completed.length : "—"}/{modules.length} modules · {hydrated ? progress : 0}%</span></div><div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-cyan-300 transition-all" style={{ width: (hydrated ? progress : 0) + "%" }} /></div></div>
    </div>
    <div className="space-y-2 p-3 sm:p-4">{modules.map((module, index) => {
      const done = completed.includes(module.id);
      const expanded = open === module.id;
      const passed = checked.includes(module.id);
      return <article key={module.id} className={"overflow-hidden rounded-2xl border " + (expanded ? "border-violet-300/30 bg-black/10" : "border-white/[0.08] bg-black/[0.06]")}>
        <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? "" : module.id)} className="flex w-full items-center gap-3 p-3 text-left sm:p-4"><span className={"grid h-9 w-9 shrink-0 place-items-center rounded-xl " + (done ? "bg-emerald-400/10 text-emerald-300" : "bg-white/[0.06] text-violet-200")}>{done ? <CheckCircle2 className="h-4 w-4" /> : <span className="text-xs font-bold">{index + 1}</span>}</span><span className="min-w-0 flex-1"><span className="block text-xs font-semibold">{module.title}</span><span className="mt-1 block text-[10px] text-white/40">{module.time} · {done ? "Completed" : "Lesson and exercise"}</span></span><ChevronDown className={"h-4 w-4 text-white/45 transition-transform " + (expanded ? "rotate-180" : "")} /></button>
        {expanded && <div className="space-y-4 border-t border-white/[0.07] p-3 sm:p-4">
          <div><p className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-cyan-200"><Target className="h-3.5 w-3.5" /> Learning outcome</p><p className="mt-1 text-xs leading-5 text-white/75">{module.objective}</p></div>
          <div className="space-y-3">{module.lesson.map((point, i) => <div key={i} className="flex gap-2.5"><span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-violet-400/10 text-[9px] font-bold text-violet-200">{i + 1}</span><p className="text-xs leading-5 text-white/70">{point}</p></div>)}</div>
          <div className="rounded-xl border border-cyan-300/15 bg-cyan-300/[0.045] p-3"><p className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-cyan-200"><Lightbulb className="h-3.5 w-3.5" /> Practical assignment</p><p className="mt-1 text-xs leading-5 text-white/75">{module.exercise}</p></div>
          <div className="rounded-xl border border-white/[0.08] bg-black/15 p-3"><p className="text-xs font-semibold">{module.question}</p><div className="mt-2 space-y-2">{module.answers.map((answer, i) => <label key={i} className={"flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-xs " + (answers[module.id] === i ? "border-violet-300/40 bg-violet-400/10 text-white" : "border-white/[0.07] text-white/65")}><input type="radio" name={"creator-course-" + module.id} checked={answers[module.id] === i} onChange={() => { setAnswers((current) => ({ ...current, [module.id]: i })); setChecked((current) => current.filter((id) => id !== module.id)); }} className="mt-0.5 accent-violet-400" /><span>{answer}</span></label>)}</div>
            {checked.includes(module.id) && <p role="status" className="mt-2 text-xs leading-5 text-emerald-200">{module.explanation}</p>}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2"><button type="button" disabled={answers[module.id] === undefined} onClick={() => check(module)} className="rounded-lg border border-violet-300/25 bg-violet-400/10 px-3 py-2 text-[10px] font-semibold text-violet-100 disabled:opacity-40">Check answer</button>{done ? <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-200"><CheckCircle2 className="h-3.5 w-3.5" /> Module completed</span> : <button type="button" disabled={!passed || !hydrated} onClick={() => { persist([...completed, module.id]); const next = modules[index + 1]; if (next) setOpen(next.id); }} className="rounded-lg bg-emerald-500 px-3 py-2 text-[10px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-35">Complete module</button>}</div>
          </div>
        </div>}
      </article>;
    })}</div>
    <div className="flex items-center justify-between gap-3 border-t border-white/[0.08] p-3 sm:p-4"><p className="text-[9px] leading-4 text-white/40">Progress syncs to your account across devices and keeps a local copy. This original course does not issue a verified Academy certificate.</p>{completed.length === modules.length && <span className="inline-flex shrink-0 items-center gap-1 text-[10px] font-semibold text-emerald-200"><Award className="h-4 w-4" /> Course complete</span>}</div>
  </section>;
}
