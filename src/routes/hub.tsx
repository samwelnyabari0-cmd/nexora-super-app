import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type ReactElement } from "react";
import {
  Mic,
  MapPin,
  Timer,
  Trash2,
  Ghost,
  Search,
  Pin,
  Archive,
  Pencil,
  X,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader, DemoBadge, Panel } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { fmtKES } from "@/features/core/data";
import {
  allModules,
  splitBill,
  monthlyCost,
  nextRenewal,
  daysUntil,
  extractTasks,
  extractTags,
  type Cycle,
  type ModuleId,
  moduleBranding,
  focusProgress,
  hubSyncLabel,
  type ModuleAccent,
} from "@/features/hub/logic";
import { useHub, newId, type HubData } from "@/features/hub/useHub";

export const Route = createFileRoute("/hub")({
  validateSearch: (search: Record<string, unknown>) => ({
    module: typeof search.module === "string" ? search.module : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Hub — mini-apps, tasks & budget — NEXORA" },
      {
        name: "description",
        content:
          "Customisable mini-apps: tasks, notes, subscriptions, split bills, deals, focus timer and workflows, saved on your device.",
      },
      { property: "og:title", content: "NEXORA Hub" },
      {
        property: "og:description",
        content: "Tasks, notes, budget, deals and focus tools in one customisable hub.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: HubPage,
});

const input = "w-full rounded-xl border bg-background px-3 py-2 text-sm";
type Update = (fn: (d: HubData) => HubData) => void;

function HubPage() {
  const hub = useHub();
  const { data } = hub;
  const visible = data.modules.filter((m) => !data.hidden.includes(m));
  const selectedModule = Route.useSearch().module;
  const validModules: ModuleId[] = ["tasks", "notes", "budget", "deals", "tools", "focus", "workflow"];
  if (selectedModule && validModules.includes(selectedModule as ModuleId)) {
    return <HubModulePage moduleId={selectedModule as ModuleId} />;
  }

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Mini-App Store"
        subtitle="Choose an app to open it on its own page."
        action={<DemoBadge className="normal-case tracking-normal">{hubSyncLabel(hub.cloud)}</DemoBadge>}
      />
      <div className="mb-5 flex items-center gap-3 rounded-2xl border p-3">
        <Ghost className="h-5 w-5 shrink-0 text-violet-400" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">ShadowBox</p>
          <p className="text-xs text-muted-foreground">
            {hub.ghostOn ? "Temporary sandbox is active." : "Test changes safely before committing them."}
          </p>
        </div>
        {hub.ghostOn ? (
          <>
            <Button size="sm" onClick={() => { hub.commitGhost(); toast.success("ShadowBox changes committed"); }}>Commit</Button>
            <Button size="sm" variant="outline" onClick={() => { hub.discardGhost(); toast("ShadowBox changes discarded"); }}>Discard</Button>
          </>
        ) : (
          <Button size="sm" variant="outline" onClick={hub.enterGhost}>Open</Button>
        )}
      </div>
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5">
        {visible.map((id) => {
          const brand = moduleBranding[id];
          const icon: Record<ModuleId, string> = {
            tasks: "☑️", notes: "📝", budget: "💰", deals: "🤝",
            tools: "🧮", focus: "⏱️", workflow: "⚡",
          };
          return (
            <Link
              key={id}
              to="/hub"
              search={{ module: id }}
              className="group flex min-h-32 flex-col items-center justify-center gap-2 rounded-2xl border bg-card p-3 text-center shadow-sm transition hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="grid h-14 w-14 place-items-center rounded-2xl bg-muted text-3xl transition group-hover:scale-105">
                {icon[id]}
              </span>
              <span className="text-sm font-semibold leading-tight">{brand.name}</span>
              <span className="text-xs text-muted-foreground">{brand.feature}</span>
            </Link>
          );
        })}
      </div>
      <p className="mt-5 text-center text-xs text-muted-foreground">
        {visible.length} mini-apps available · Your data stays saved in your Hub.
      </p>
    </div>
  );
}


export function HubModulePage({ moduleId }: { moduleId: ModuleId }) {
  const hub = useHub();
  const { data, update } = hub;
  const [searchOpen, setSearchOpen] = useState(false);
  const module = allModules.find((item) => item.id === moduleId);
  const brand = moduleBranding[moduleId];
  if (!module || !brand) return <div className="p-6">Mini-app not found.</div>;
  const blocks: Record<ModuleId, ReactElement> = {
    tasks: <Tasks data={data} update={update} />,
    notes: <Notes data={data} update={update} searchOpen={searchOpen} />,
    budget: <Budget data={data} update={update} />,
    deals: <Deals data={data} update={update} />,
    tools: <QuickTools />,
    focus: <Focus update={update} />,
    workflow: <Workflow update={update} />,
  };
  return (
    <div className="mx-auto max-w-3xl">
      {moduleId === "notes" ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link to="/hub" search={{}} className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium hover:bg-muted">
              ← Mini-App Store
            </Link>
            <div className="flex items-center gap-2">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-slate-500/15 text-xl">📝</span>
              <div><h1 className="font-semibold leading-tight">MindGrid</h1><p className="text-xs text-muted-foreground">Notes</p></div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={async () => {
              const result = await hub.syncNow();
              if (result.ok) toast.success(result.message);
              else toast.error(result.message);
            }} title={hub.syncMessage || "Sync notes with your Nexora account"} className="rounded-full border px-3 py-2 text-xs font-medium hover:bg-muted" aria-label="Sync notes now">
              <span className={hub.cloud === "error" ? "mr-1 text-red-400" : "mr-1 text-emerald-400"}>●</span>
              {hubSyncLabel(hub.cloud)}
            </button>
            <Button size="icon" variant="ghost" aria-label="Search notes" onClick={() => setSearchOpen((v) => !v)}>
              {searchOpen ? <X className="h-4 w-4" /> : <Search className="h-4 w-4" />}
            </Button>
          </div>
          {hub.syncMessage && <p role="status" className={`w-full text-right text-[11px] ${hub.cloud === "error" ? "text-red-400" : "text-muted-foreground"}`}>{hub.syncMessage}</p>}
          {hub.lastSyncedAt > 0 && <p className="w-full text-right text-[11px] text-muted-foreground">Last synced {new Date(hub.lastSyncedAt).toLocaleString()}</p>}
        </div>
      ) : (
        <>
          <div className="mb-4 flex items-center justify-between gap-3">
            <Link to="/hub" search={{}} className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium hover:bg-muted">
              ← Mini-App Store
            </Link>
            <DemoBadge className="normal-case tracking-normal">{hubSyncLabel(hub.cloud)}</DemoBadge>
          </div>
          <div className="mb-4 rounded-2xl border bg-card p-4">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{brand.feature}</p>
            <h1 className="mt-1 text-2xl font-bold">{brand.name}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{brand.description}</p>
          </div>
        </>
      )}
      <Panel>{blocks[moduleId]}</Panel>
    </div>
  );
}

const brandAccent: Record<ModuleAccent, string> = {
  emerald: "text-emerald-400",
  cyan: "text-cyan-400",
  violet: "text-violet-400",
  indigo: "text-indigo-400",
  slate: "text-slate-300",
  amber: "text-amber-400",
};

function Title({
  children,
  badge,
  brandId,
}: {
  children: string;
  badge?: string;
  brandId?: ModuleId;
}) {
  const brand = brandId ? moduleBranding[brandId] : null;
  return (
    <div className="mb-3 flex items-center justify-between">
      <div>
        <h2 className={`font-display font-semibold ${brand ? brandAccent[brand.accent] : ""}`}>{brand?.name ?? children}</h2>
        {brand && <p className="text-xs text-muted-foreground">{brand.feature} · {brand.description}</p>}
      </div>
      {badge && <DemoBadge>{badge}</DemoBadge>}
    </div>
  );
}

function Tasks({ data, update }: { data: HubData; update: Update }) {
  const [t, setT] = useState("");
  const add = () => {
    if (!t.trim()) return;
    update((d) => ({ ...d, tasks: [{ id: newId(), text: t.trim(), done: false }, ...d.tasks] }));
    setT("");
  };
  return (
    <>
      <Title brandId="tasks">Tasks</Title>
      <form
        className="mb-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input
          aria-label="New task"
          value={t}
          onChange={(e) => setT(e.target.value)}
          placeholder="Add a task"
          className={input}
        />
        <Button type="submit">Add</Button>
      </form>
      {data.tasks.length ? (
        <ul>
          {data.tasks.map((x) => (
            <li key={x.id} className="flex items-center gap-2 py-1 text-sm">
              <input
                type="checkbox"
                aria-label={`Done: ${x.text}`}
                checked={x.done}
                onChange={() =>
                  update((d) => ({
                    ...d,
                    tasks: d.tasks.map((y) => (y.id === x.id ? { ...y, done: !y.done } : y)),
                  }))
                }
              />
              <span className={`flex-1 transition-colors motion-reduce:transition-none ${x.done ? "line-through text-muted-foreground" : ""}`}>
                {x.text}
              </span>
              <Button
                size="icon"
                variant="ghost"
                aria-label="Delete task"
                onClick={() =>
                  update((d) => ({ ...d, tasks: d.tasks.filter((y) => y.id !== x.id) }))
                }
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No tasks yet.</p>
      )}
    </>
  );
}

function Notes({
  data,
  update,
  searchOpen,
}: {
  data: HubData;
  update: Update;
  searchOpen: boolean;
}) {
  const [t, setT] = useState("");
  const [title, setTitle] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "actionable" | "pinned" | "drafts" | "archived">("all");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [showTemplates, setShowTemplates] = useState(false);
  const [openedNoteId, setOpenedNoteId] = useState<string | null>(null);
  const items = extractTasks(t);
  const tags = extractTags(t);
  const allTags = [...new Set(data.notes.flatMap((note) => extractTags(note.text)))].sort();
  const activeNotes = data.notes.filter((note) => {
    if (filter === "archived") return !!note.archived;
    if (note.archived) return false;
    if (filter === "pinned" && !note.pinned) return false;
    if (filter === "drafts" && !note.draft) return false;
    if (filter === "actionable" && !extractTasks(note.text).length) return false;
    if (filter === "all" && note.draft) return false;
    return true;
  }).filter((note) => !query.trim() || `${note.title ?? ""} ${note.text}`.toLowerCase().includes(query.trim().toLowerCase()));

  const resetEditor = () => {
    setT("");
    setTitle("");
    setEditingId(null);
    setSelected([]);
  };
  const saveNote = (draft = false) => {
    if (!t.trim()) return;
    const noteTitle = title.trim() || t.trim().split("\n")[0].replace(/^#\s*/, "").slice(0, 72) || "Untitled note";
    const note = {
      id: editingId ?? newId(),
      title: noteTitle,
      text: t.trim(),
      at: Date.now(),
      pinned: editingId ? !!data.notes.find((n) => n.id === editingId)?.pinned : false,
      archived: false,
      draft,
    };
    update((d) => ({
      ...d,
      notes: editingId
        ? d.notes.map((n) => n.id === editingId ? { ...n, ...note } : n)
        : [note, ...d.notes],
    }));
    toast.success(draft ? "Draft saved" : editingId ? "Note updated" : "Note saved");
    resetEditor();
  };
  const editNote = (note: HubData["notes"][number]) => {
    setEditingId(note.id);
    setTitle(note.title ?? "");
    setT(note.text);
    setSelected([]);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const toggleChecklist = (noteId: string, lineIndex: number) => {
    update((d) => ({
      ...d,
      notes: d.notes.map((note) => {
        if (note.id !== noteId) return note;
        let index = -1;
        const text = note.text.split("\n").map((line) => {
          if (/^\s*[-*]\s*\[[ xX]\]/.test(line)) index += 1;
          if (index === lineIndex) return line.replace(/\[([ xX])\]/, (_, mark: string) => mark.trim() ? "[ ]" : "[x]");
          return line;
        }).join("\n");
        return { ...note, text };
      }),
    }));
  };
  const toggleSelected = (item: string) => setSelected((current) =>
    current.includes(item) ? current.filter((x) => x !== item) : [...current, item]
  );
  const extractSelected = () => {
    const tasks = selected.length ? selected : items;
    if (!tasks.length) return;
    update((d) => ({
      ...d,
      tasks: [...tasks.map((text) => ({ id: newId(), text, done: false })), ...d.tasks],
    }));
    toast.success(`${tasks.length} tasks added to MindGrid Tasks`);
    setSelected([]);
  };
  const insertTemplate = (kind: string) => {
    const templates: Record<string, { title: string; text: string }> = {
      meeting: { title: "Meeting Notes", text: "## Meeting\nDate:\nAttendees:\n\n## Discussion\n- \n\n## Decisions\n- \n\n## Action items\n- [ ] " },
      standup: { title: "Daily Standup", text: "## Yesterday\n- \n\n## Today\n- [ ] \n\n## Blockers\n- " },
      brain: { title: "Brain Dump", text: "## Thoughts\n\n## Ideas\n- \n\n## Next actions\n- [ ] " },
      brief: { title: "Project Brief", text: "## Goal\n\n## Audience\n\n## Key points\n- \n\n## Next steps\n- [ ] " },
    };
    const template = templates[kind];
    if (template) { setTitle(template.title); setT(template.text); }
    setShowTemplates(false);
  };
  const applyCommand = (value: string) => {
    if (value.startsWith("/task ")) setT((current) => `${current}${current ? "\n" : ""}- [ ] ${value.slice(6)}`);
    else if (value === "/meeting") insertTemplate("meeting");
    else if (value === "/idea") { setTitle("Idea"); setT((current) => `${current}${current ? "\n" : ""}## Idea\n`); }
  };

  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-2">
        <div><p className="text-sm font-semibold">Quick capture</p><p className="text-xs text-muted-foreground">Capture a thought. Turn it into a next action.</p></div>
        <Button type="button" variant="outline" size="sm" onClick={() => setShowTemplates((v) => !v)}>Templates</Button>
      </div>
      {searchOpen && <input aria-label="Search notes" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search titles, notes and tags…" className={input + " mb-3"} />}
      {showTemplates && (
        <div className="mb-3 grid grid-cols-2 gap-2 rounded-xl border p-2">
          <Button variant="outline" size="sm" onClick={() => insertTemplate("meeting")}>Meeting notes</Button>
          <Button variant="outline" size="sm" onClick={() => insertTemplate("standup")}>Daily standup</Button>
          <Button variant="outline" size="sm" onClick={() => insertTemplate("brain")}>Brain dump</Button>
          <Button variant="outline" size="sm" onClick={() => insertTemplate("brief")}>Project brief</Button>
        </div>
      )}
      <div className="rounded-2xl border bg-card p-3 shadow-sm">
        <input aria-label="Note title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title (optional — generated from first line)" className={input + " mb-2 font-semibold"} />
        <textarea
          aria-label="Note"
          value={t}
          onChange={(e) => {
            setT(e.target.value);
          }}
          rows={5}
          placeholder="Write a thought… use #tags, @mentions, - bullets or - [ ] checklists."
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              const command = t.split("\n").at(-1) ?? "";
              if (command.startsWith("/")) {
                e.preventDefault();
                setT((current) => current.split("\n").slice(0, -1).join("\n"));
                applyCommand(command);
              }
            }
          }}
          className={input + " resize-y"}
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <VoiceButton onText={(value) => setT((current) => `${current}${current ? "\n" : ""}${value}`)} />
          <span className="text-xs text-muted-foreground">Voice to text</span>
          <span className="ml-auto text-xs text-muted-foreground">{t.trim() ? t.trim().split(/\s+/).length : 0} words</span>
        </div>
        {t && (
          <div className="mt-2 rounded-xl bg-muted/40 p-2 text-xs">
            <div className="flex flex-wrap gap-1">{tags.map((tag) => <span key={tag} className="rounded-full bg-background px-2 py-1">#{tag}</span>)}</div>
            {items.length > 0 && (
              <div className="mt-2 space-y-1">
                <p className="text-muted-foreground">{items.length} possible action items detected · choose what to send</p>
                {items.map((item) => <label key={item} className="flex items-center gap-2"><input type="checkbox" checked={selected.includes(item)} onChange={() => toggleSelected(item)} /><span>{item}</span></label>)}
              </div>
            )}
          </div>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <Button disabled={!t.trim()} onClick={() => saveNote(false)}>{editingId ? "Update note" : "Save note"}</Button>
          <Button variant="outline" disabled={!t.trim()} onClick={() => saveNote(true)}>Save draft</Button>
          <Button variant="outline" disabled={!items.length} onClick={extractSelected}><Sparkles className="mr-1 h-4 w-4" />Extract actions ({selected.length || items.length})</Button>
          {editingId && <Button variant="ghost" onClick={resetEditor}>Cancel edit</Button>}
        </div>
      </div>

      <div className="my-4 flex gap-2 overflow-x-auto pb-1">
        {(["all", "actionable", "pinned", "drafts", "archived"] as const).map((value) => (
          <button key={value} type="button" onClick={() => setFilter(value)} className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium ${filter === value ? "border-primary bg-primary/10 text-foreground" : "text-muted-foreground hover:bg-muted"}`}>
            {value === "all" ? "All notes" : value === "actionable" ? "Actionable" : value === "pinned" ? "Pinned 📌" : value === "drafts" ? "Drafts" : "Archived"}
          </button>
        ))}
      </div>
      {allTags.length > 0 && <div className="mb-3 flex gap-2 overflow-x-auto pb-1">{allTags.map((tag) => <button key={tag} type="button" onClick={() => { setQuery(`#${tag}`); }} className="shrink-0 rounded-full bg-muted px-3 py-1 text-xs">#{tag}</button>)}</div>}

      <div className="max-h-[50vh] overflow-y-auto overscroll-contain rounded-2xl border p-2 sm:p-3">
        {openedNoteId ? (() => {
          const note = activeNotes.find((item) => item.id === openedNoteId);
          if (!note) return (
            <div className="space-y-3">
              <Button size="sm" variant="outline" onClick={() => setOpenedNoteId(null)}>← All notes</Button>
              <p className="text-sm text-muted-foreground">This note is no longer in the current list.</p>
            </div>
          );
          return (
            <article className="space-y-3">
              <Button size="sm" variant="outline" onClick={() => setOpenedNoteId(null)}>← All notes</Button>
              <div>
                <p className="text-xs text-muted-foreground">Note details</p>
                <h3 className="mt-1 text-lg font-semibold">{note.title || note.text.split("\\n")[0].slice(0, 72) || "Untitled note"}</h3>
                <p className="mt-1 text-[11px] text-muted-foreground">{new Date(note.at).toLocaleString()}</p>
              </div>
              {extractTags(note.text).length > 0 && (
                <div className="flex flex-wrap gap-1">{extractTags(note.text).map((tag) => <span key={tag} className="rounded-full bg-muted px-2 py-0.5 text-[10px]">#{tag}</span>)}</div>
              )}
              <div className="whitespace-pre-wrap break-words rounded-xl bg-muted/30 p-3 text-sm leading-relaxed">
                {note.text.split("\\n").map((line, index) => {
                  const match = line.match(/^\\s*[-*]\\s*\\[([ xX])\\]\\s*(.*)$/);
                  if (!match) return <p key={index}>{line || "\\u00a0"}</p>;
                  return <label key={index} className="flex items-start gap-2 py-0.5">
                    <input type="checkbox" checked={match[1].toLowerCase() === "x"} onChange={() => toggleChecklist(note.id, note.text.split("\\n").slice(0, index + 1).filter((row) => /^\\s*[-*]\\s*\\[[ xX]\\]/.test(row)).length - 1)} className="mt-1" />
                    <span className={match[1].toLowerCase() === "x" ? "text-muted-foreground line-through" : ""}>{match[2]}</span>
                  </label>;
                })}
              </div>
              <div className="flex flex-wrap gap-2 border-t pt-3">
                <Button size="sm" onClick={() => { editNote(note); setOpenedNoteId(null); }}> <Pencil className="mr-1 h-4 w-4" /> Edit note</Button>
                <Button size="sm" variant="outline" onClick={() => update((d) => ({ ...d, notes: d.notes.map((n) => n.id === note.id ? { ...n, pinned: !n.pinned } : n) }))}>{note.pinned ? "Unpin" : "Pin"} note</Button>
              </div>
            </article>
          );
        })() : (
          <div className="space-y-2">
            <p className="px-1 pb-1 text-xs text-muted-foreground">Saved notes · select a numbered title to open it</p>
            {activeNotes.map((note, index) => (
              <div key={note.id} className="flex items-center gap-3 rounded-xl border bg-card px-3 py-3">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-sm font-semibold tabular-nums text-primary">{index + 1}</span>
                <button type="button" onClick={() => setOpenedNoteId(note.id)} className="min-w-0 flex-1 text-left text-sm font-semibold hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md">
                  <span className="block truncate">{note.title || note.text.split("\\n")[0].slice(0, 72) || "Untitled note"}</span>
                  <span className="mt-1 block text-[11px] font-normal text-muted-foreground">{new Date(note.at).toLocaleString()}{note.pinned ? " · 📌 Pinned" : ""}</span>
                </button>
                <Button size="icon" variant="ghost" aria-label={`Edit ${note.title || "note"}`} onClick={() => editNote(note)}><Pencil className="h-4 w-4" /></Button>
                <Button size="icon" variant="ghost" aria-label={`Delete ${note.title || "note"}`} onClick={() => {
                  update((d) => ({ ...d, notes: d.notes.filter((n) => n.id !== note.id) }));
                  toast("Note deleted", { action: { label: "Undo", onClick: () => update((d) => ({ ...d, notes: [note, ...d.notes] })) } });
                }}><Trash2 className="h-4 w-4" /></Button>
              </div>
            ))}
            {!activeNotes.length && <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">No notes in this view yet. Capture your first thought above.</p>}
          </div>
        )}
      </div>
    </>
  );
}

function Budget({ data, update }: { data: HubData; update: Update }) {
  const [name, setName] = useState("");
  const [amt, setAmt] = useState("");
  const [cycle, setCycle] = useState<Cycle>("monthly");
  const [start, setStart] = useState("");
  const [total, setTotal] = useState("");
  const [people, setPeople] = useState("2");
  const [today, setToday] = useState<Date | null>(null);
  useEffect(() => setToday(new Date()), []);
  const shares = splitBill(Number(total), Number(people));
  return (
    <>
      <Title brandId="budget" badge="Manual entries">Subscriptions & bills</Title>
      <form
        className="grid grid-cols-2 gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const a = Number(amt);
          if (!name.trim() || !(a > 0) || !start) {
            toast.error("Enter a name, amount and start date");
            return;
          }
          update((d) => ({
            ...d,
            subs: [...d.subs, { id: newId(), name: name.trim(), amount: a, cycle, start }],
          }));
          setName("");
          setAmt("");
        }}
      >
        <input
          aria-label="Subscription name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Gym"
          className={input}
        />
        <input
          aria-label="Amount KES"
          inputMode="decimal"
          value={amt}
          onChange={(e) => setAmt(e.target.value.replace(/[^\d.]/g, ""))}
          placeholder="KES"
          className={input}
        />
        <select
          aria-label="Billing cycle"
          value={cycle}
          onChange={(e) => setCycle(e.target.value as Cycle)}
          className={input}
        >
          <option value="weekly">Weekly</option>
          <option value="monthly">Monthly</option>
          <option value="yearly">Yearly</option>
        </select>
        <input
          aria-label="Start date"
          type="date"
          value={start}
          onChange={(e) => setStart(e.target.value)}
          className={input}
        />
        <Button type="submit" className="col-span-2">
          Add subscription
        </Button>
      </form>
      <ul className="mt-2 text-sm">
        {today &&
          data.subs.map((s) => {
            const n = nextRenewal(s.start, s.cycle, today);
            const days = daysUntil(n, today);
            return (
              <li key={s.id} className="flex items-center gap-2 border-b py-1.5">
                <span className="flex-1">
                  {s.name} · {fmtKES(s.amount)}/{s.cycle.replace("ly", "")}
                </span>
                <span className={days <= 3 ? "text-warning" : "text-muted-foreground"}>
                  {days === 0 ? "due today" : `in ${days}d`}
                </span>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Delete ${s.name}`}
                  onClick={() =>
                    update((d) => ({ ...d, subs: d.subs.filter((x) => x.id !== s.id) }))
                  }
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </li>
            );
          })}
      </ul>
      <p className="mt-1 text-xs text-muted-foreground">
        Reminders show here when renewals are 3 days away. No bank is connected.
      </p>
      <div className="mt-4 border-t pt-3">
        <p className="mb-2 text-sm font-semibold">
          Split a bill{" "}
          <span className="text-xs text-warning">(calculator only — no money moves)</span>
        </p>
        <div className="flex gap-2">
          <input
            aria-label="Bill total"
            inputMode="decimal"
            value={total}
            onChange={(e) => setTotal(e.target.value.replace(/[^\d.]/g, ""))}
            placeholder="Total KES"
            className={input}
          />
          <input
            aria-label="People"
            type="number"
            min={1}
            max={50}
            value={people}
            onChange={(e) => setPeople(e.target.value)}
            className={`${input} w-20`}
          />
        </div>
        {shares.length > 0 && (
          <p className="mt-2 text-sm">Each pays: {[...new Set(shares)].map(fmtKES).join(" or ")}</p>
        )}
      </div>
    </>
  );
}

const deals = [
  { name: "Two-for-one coffee", place: "Java House", city: "Nairobi" },
  { name: "Phone screen repair -15%", place: "FixIt Westlands", city: "Nairobi" },
  { name: "Ferry-side lunch special", place: "Old Town Café", city: "Mombasa" },
  { name: "Verified plumber callout", place: "PipePro", city: "Kisumu" },
  { name: "Matatu art tour", place: "Nakuru Walks", city: "Nakuru" },
];
function Deals({ data, update }: { data: HubData; update: Update }) {
  const [status, setStatus] = useState("");
  const locate = () => {
    if (!navigator.geolocation) {
      setStatus("Location isn't supported here — pick a city.");
      return;
    }
    setStatus("Asking for permission…");
    navigator.geolocation.getCurrentPosition(
      (p) =>
        setStatus(
          `Location received (${p.coords.latitude.toFixed(2)}, ${p.coords.longitude.toFixed(2)}). Sample listings aren't geo-matched yet — pick your city.`,
        ),
      (e) =>
        setStatus(
          e.code === 1
            ? "Location permission denied — pick a city instead."
            : "Couldn't get location — pick a city.",
        ),
      { timeout: 8000 },
    );
  };
  return (
    <>
      <Title brandId="deals" badge="Sample listings">Deals & services</Title>
      <div className="flex gap-2">
        <select
          aria-label="City"
          value={data.city}
          onChange={(e) => update((d) => ({ ...d, city: e.target.value }))}
          className={input}
        >
          {["Nairobi", "Mombasa", "Kisumu", "Nakuru"].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <Button variant="outline" onClick={locate}>
          <MapPin className="h-4 w-4" /> Use location
        </Button>
      </div>
      {status && (
        <p role="status" className="mt-2 text-xs text-muted-foreground">
          {status}
        </p>
      )}
      <ul className="mt-2 text-sm">
        {deals
          .filter((d) => d.city === data.city)
          .map((d) => (
            <li key={d.name} className="border-b py-1.5">
              {d.name} · <span className="text-muted-foreground">{d.place}</span>
            </li>
          ))}
      </ul>
      <p className="mt-1 text-xs text-muted-foreground">
        Sample data; "verified" is not checked by anyone yet.
      </p>
    </>
  );
}

function QuickTools() {
  const [kes, setKes] = useState("");
  const [tip, setTip] = useState("10");
  return (
    <>
      <Title brandId="tools">Bill split & tip calculator</Title>
           <label className="text-sm">Tip calculator</label>
      <div className="flex gap-2">
        <input
          aria-label="Bill KES"
          inputMode="decimal"
          value={kes}
          onChange={(e) => setKes(e.target.value.replace(/[^\d.]/g, ""))}
          placeholder="Bill KES"
          className={input}
        />
        <input
          aria-label="Tip percent"
          type="number"
          value={tip}
          onChange={(e) => setTip(e.target.value)}
          className={`${input} w-20`}
        />
      </div>
      {Number(kes) > 0 && (
        <p className="mt-2 text-sm">
          Tip {fmtKES((Number(kes) * Number(tip)) / 100)} · Total{" "}
          {fmtKES(Number(kes) * (1 + Number(tip) / 100))}
        </p>
      )}
    </>
  );
}

function Focus({ update }: { update: Update }) {
  const [left, setLeft] = useState(25 * 60);
  const [run, setRun] = useState(false);
  useEffect(() => {
    if (!run) return;
    const t = setInterval(() => setLeft((s) => s - 1), 1000);
    return () => clearInterval(t);
  }, [run]);
  useEffect(() => {
    if (left <= 0) {
      setRun(false);
      setLeft(25 * 60);
      update((d) => ({ ...d, focusMinutes: d.focusMinutes + 25 }));
      toast.success("Focus session done — 25 minutes logged");
    }
  }, [left, update]);
  const progressPercent = focusProgress(left);
  const progress = progressPercent / 100;
  const circumference = 2 * Math.PI * 54;
  return (
    <>
      <Title brandId="focus" badge="Solo, local">Focus timer</Title>
      <div className="relative mx-auto my-3 grid h-40 w-40 place-items-center">
        <svg viewBox="0 0 120 120" className="absolute inset-0 h-full w-full -rotate-90" role="img" aria-label={`Focus session ${progressPercent} percent complete`}>
          <circle cx="60" cy="60" r="54" fill="none" stroke="currentColor" strokeOpacity=".12" strokeWidth="8" />
          <circle
            cx="60" cy="60" r="54" fill="none" stroke="currentColor"
            className="text-violet-400 motion-safe:transition-[stroke-dashoffset] motion-safe:duration-500"
            strokeWidth="8" strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - progress)}
          />
        </svg>
        <div className="text-center">
          <p className="font-display text-4xl font-bold tabular-nums" aria-live="polite">
            {String(Math.floor(left / 60)).padStart(2, "0")}:{String(left % 60).padStart(2, "0")}
          </p>
          <p className="text-xs text-muted-foreground">{progressPercent}% complete</p>
        </div>
      </div>
      <div className="mt-3 flex justify-center gap-2">
        <Button onClick={() => setRun(!run)}>
          <Timer className="h-4 w-4" />
          {run ? "Pause" : "Start"}
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            setRun(false);
            setLeft(25 * 60);
          }}
        >
          Reset
        </Button>
      </div>
      <p className="mt-2 text-center text-xs text-muted-foreground">
        Shared co-op rooms need a realtime backend — not connected.
      </p>
    </>
  );
}

function Workflow({ update }: { update: Update }) {
  const [text, setText] = useState("");
  const [out, setOut] = useState<string[] | null>(null);
  return (
    <>
      <Title brandId="workflow">Micro-workflows</Title>
      <p className="mb-2 text-xs text-muted-foreground">
        Voice or text → Extract action items → Tasks. Runs locally; nothing saves until you commit.
      </p>
      <div className="flex gap-2">
        <textarea
          aria-label="Workflow input"
          rows={3}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Dictate or type: call the landlord. - buy data bundle"
          className={input}
        />
        <VoiceButton onText={(t) => setText((x) => `${x} ${t}`.trim())} />
      </div>
      <div className="mt-2 flex gap-2">
        <Button
          variant="outline"
          disabled={!text.trim()}
          onClick={() => setOut(extractTasks(text))}
        >
          Run
        </Button>
        <Button
          disabled={!out?.length}
          onClick={() => {
            update((d) => ({
              ...d,
              tasks: [...out!.map((t) => ({ id: newId(), text: t, done: false })), ...d.tasks],
            }));
            toast.success("Committed to Tasks");
            setOut(null);
            setText("");
          }}
        >
          Commit
        </Button>
      </div>
      {out && (
        <p className="mt-2 text-sm">
          {out.length
            ? out.join(" · ")
            : "No action items found. Start lines with '-' or a verb like call, buy, send."}
        </p>
      )}
    </>
  );
}

type SpeechCtor = new () => {
  lang: string;
  interimResults: boolean;
  onresult: (e: { results: { 0: { transcript: string } }[] }) => void;
  onerror: (e: { error: string }) => void;
  onend: () => void;
  start(): void;
};
function VoiceButton({ onText }: { onText: (t: string) => void }) {
  const [on, setOn] = useState(false);
  const Ctor = useMemo<SpeechCtor | undefined>(
    () =>
      typeof window === "undefined"
        ? undefined
        : ((window as unknown as Record<string, SpeechCtor>).SpeechRecognition ??
          (window as unknown as Record<string, SpeechCtor>).webkitSpeechRecognition),
    [],
  );
  const start = () => {
    if (!Ctor) {
      toast.error("Voice input isn't supported in this browser — type instead.");
      return;
    }
    const r = new Ctor();
    r.lang = "en-KE";
    r.interimResults = false;
    r.onresult = (e) => onText(e.results[0]?.[0].transcript ?? "");
    r.onerror = (e) =>
      toast.error(
        e.error === "not-allowed"
          ? "Microphone permission denied."
          : "Voice input failed — type instead.",
      );
    r.onend = () => setOn(false);
    setOn(true);
    r.start();
  };
  return (
    <Button
      type="button"
      variant={on ? "default" : "outline"}
      size="icon"
      aria-label="Voice input"
      onClick={start}
    >
      <Mic className="h-4 w-4" />
    </Button>
  );
} 
