import { useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { HubData, Task } from "@/features/hub/useHub";
import { newId } from "@/features/hub/useHub";

type Update = (fn: (d: HubData) => HubData) => void;
type Priority = "high" | "medium" | "low";
type RichTask = Task & {
  priority?: Priority;
  dueDate?: string;
  dueTime?: string;
  tag?: string;
  pinned?: boolean;
  sourceNoteId?: string;
  sourceNoteTitle?: string;
  subtasks?: { id: string; text: string; done: boolean }[];
};

const today = () => new Date().toISOString().slice(0, 10);
const tomorrow = () => {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  return date.toISOString().slice(0, 10);
};

function parseTask(raw: string) {
  let text = raw.trim();
  let dueDate: string | undefined;
  let dueTime: string | undefined;
  const priorityMatch = text.match(/!(high|medium|low)\b/i);
  const priority = (priorityMatch?.[1]?.toLowerCase() as Priority | undefined) ?? "medium";
  if (priorityMatch) text = text.replace(priorityMatch[0], "").trim();
  const timeMatch = text.match(/\b(1[0-2]|[1-9])(?::([0-5]\d))?\s*(am|pm)\b/i);
  if (timeMatch) { let hour = Number(timeMatch[1]) % 12; if (timeMatch[3].toLowerCase() === "pm") hour += 12; dueTime = `${String(hour).padStart(2, "0")}:${timeMatch[2] ?? "00"}`; text = text.replace(timeMatch[0], "").trim(); }
  const tagMatch = text.match(/#([\p{L}\d_-]+)/u);
  const tag = tagMatch?.[1]?.toLowerCase();
  if (tagMatch) text = text.replace(tagMatch[0], "").trim();
  if (/\btomorrow\b/i.test(text)) {
    dueDate = tomorrow();
    text = text.replace(/\btomorrow\b/i, "").trim();
  } else if (/\btoday\b/i.test(text)) {
    dueDate = today();
    text = text.replace(/\btoday\b/i, "").trim();
  }
  return { text: text.replace(/\s+/g, " ").trim(), dueDate, dueTime, priority, tag };
}

function dueLabel(value?: string) {
  if (!value) return null;
  const delta = Math.round((new Date(value + "T00:00:00").getTime() - new Date(today() + "T00:00:00").getTime()) / 86400000);
  if (delta < 0) return { label: "Overdue", style: "bg-rose-500/15 text-rose-300" };
  if (delta === 0) return { label: "Today", style: "bg-amber-500/15 text-amber-300" };
  if (delta === 1) return { label: "Tomorrow", style: "bg-amber-500/15 text-amber-300" };
  return { label: new Date(value + "T00:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short" }), style: "bg-muted text-muted-foreground" };
}

export function Tasks({ data, update }: { data: HubData; update: Update }) {
  const [draft, setDraft] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "today" | "notes" | "done">("all");
  const [completedOpen, setCompletedOpen] = useState(false);
  const [subtaskDraft, setSubtaskDraft] = useState("");
  const touchStartX = useRef<number | null>(null);
  const tasks = data.tasks as RichTask[];
  const selected = tasks.find((task) => task.id === selectedId);
  const doneCount = tasks.filter((task) => task.done).length;
  const active = tasks.filter((task) => !task.done);
  const visible = useMemo(() => {
    const list = tasks.filter((task) => {
      if (filter === "today") return !task.done && task.dueDate === today();
      if (filter === "notes") return !task.done && !!task.sourceNoteId;
      if (filter === "done") return task.done;
      return !task.done;
    });
    return [...list].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
  }, [tasks, filter]);
  const addTask = () => {
    const parsed = parseTask(draft);
    if (!parsed.text) return;
    const task: RichTask = { id: newId(), ...parsed, done: false, subtasks: [] };
    update((current) => ({ ...current, tasks: [task, ...current.tasks] }));
    setDraft("");
    toast.success("Task added");
  };
  const toggleDone = (id: string) => update((current) => ({
    ...current,
    tasks: current.tasks.map((task) => task.id === id ? { ...task, done: !task.done } : task),
  }));
  const deleteTask = (task: RichTask) => {
    update((current) => ({ ...current, tasks: current.tasks.filter((item) => item.id !== task.id) }));
    toast("Task deleted", { action: { label: "Undo", onClick: () => update((current) => ({ ...current, tasks: [task, ...current.tasks] })) } });
    if (selectedId === task.id) setSelectedId(null);
  };
  const pinTask = (task: RichTask) => {
    const pinnedCount = tasks.filter((item) => item.pinned && item.id !== task.id).length;
    if (!task.pinned && pinnedCount >= 3) {
      toast.error("Focus Today is limited to 3 pinned tasks.");
      return;
    }
    update((current) => ({ ...current, tasks: current.tasks.map((item) => item.id === task.id ? { ...item, pinned: !item.pinned } : item) }));
  };
  const addSubtask = () => {
    if (!selected || !subtaskDraft.trim()) return;
    update((current) => ({ ...current, tasks: current.tasks.map((task) => task.id === selected.id ? { ...task, subtasks: [...((task as RichTask).subtasks ?? []), { id: newId(), text: subtaskDraft.trim(), done: false }] } : task) }));
    setSubtaskDraft("");
  };
  const updateTask = (id: string, patch: Partial<RichTask>) => update((current) => ({
    ...current, tasks: current.tasks.map((task) => task.id === id ? { ...task, ...patch } : task),
  }));

  return (
    <div className="space-y-3">
      <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); addTask(); }}>
        <input aria-label="Add a task" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Add a task… #tag !high tomorrow" className="min-w-0 flex-1 rounded-xl border bg-background px-3 py-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-violet-500" />
        <Button type="submit" className="bg-violet-600 hover:bg-violet-500">Add</Button>
      </form>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-[130px] flex-1 items-center gap-2">
          <span className="whitespace-nowrap text-[11px] tabular-nums text-muted-foreground">{doneCount} of {tasks.length} done</span>
          <div className="h-1.5 min-w-10 flex-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-violet-500 transition-all" style={{ width: `${tasks.length ? (doneCount / tasks.length) * 100 : 0}%` }} /></div>
        </div>
        <div className="flex gap-1 overflow-x-auto">
          {(["all", "today", "notes", "done"] as const).map((value) => <button key={value} type="button" onClick={() => { setFilter(value); setSelectedId(null); }} className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] ${filter === value ? "border-violet-500/60 bg-violet-500/15 text-violet-200" : "text-muted-foreground"}`}>{value === "all" ? "All" : value === "today" ? "Today" : value === "notes" ? "From Notes" : "Done"}</button>)}
        </div>
      </div>
      {selected ? (
        <article className="max-h-[50vh] space-y-3 overflow-y-auto overscroll-contain rounded-xl border bg-[#16161e] p-3">
          <Button size="sm" variant="outline" onClick={() => setSelectedId(null)}>← All tasks</Button>
          <div className="flex items-start gap-2">
            <input type="checkbox" aria-label="Mark task complete" checked={selected.done} onChange={() => toggleDone(selected.id)} className="mt-1 accent-violet-500" />
            <div className="min-w-0 flex-1">
              <p className={`text-base font-semibold ${selected.done ? "text-muted-foreground line-through" : ""}`}>{selected.text}</p>
              <p className="mt-1 text-[11px] text-muted-foreground">Task details · {selected.priority ?? "medium"} priority</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs text-muted-foreground">Due <input aria-label="Task due date" type="date" value={selected.dueDate ?? ""} onChange={(event) => updateTask(selected.id, { dueDate: event.target.value || undefined })} className="ml-1 rounded-md border bg-background px-2 py-1 text-xs" /></label>
            <label className="text-xs text-muted-foreground">Time <input aria-label="Task due time" type="time" value={selected.dueTime ?? ""} onChange={(event) => updateTask(selected.id, { dueTime: event.target.value || undefined })} className="ml-1 rounded-md border bg-background px-2 py-1 text-xs" /></label>
          <label className="text-xs text-muted-foreground">Priority <select aria-label="Task priority" value={selected.priority ?? "medium"} onChange={(event) => updateTask(selected.id, { priority: event.target.value as Priority })} className="ml-1 rounded-md border bg-background px-2 py-1 text-xs"><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select></label>
            <label className="text-xs text-muted-foreground">Tag <input aria-label="Task tag" value={selected.tag ?? ""} onChange={(event) => updateTask(selected.id, { tag: event.target.value.replace(/^#/, "") || undefined })} placeholder="tag" className="ml-1 w-24 rounded-md border bg-background px-2 py-1 text-xs" /></label>
            <Button size="sm" variant="outline" onClick={() => pinTask(selected)}>{selected.pinned ? "Unpin" : "Pin to Focus Today"}</Button>
          </div>
          {selected.sourceNoteId && <Link to="/hub" search={{ module: "notes", note: selected.sourceNoteId } as never} className="inline-flex rounded-full bg-violet-500/10 px-2 py-1 text-xs text-violet-300">📝 From Note · Open source note</Link>}
          <div className="border-t border-white/10 pt-3">
            <div className="mb-2 flex items-center justify-between"><p className="text-sm font-semibold">Subtasks</p><span className="text-xs text-muted-foreground">{(selected.subtasks ?? []).filter((item) => item.done).length}/{(selected.subtasks ?? []).length}</span></div>
            <div className="space-y-1.5">{(selected.subtasks ?? []).map((subtask) => <label key={subtask.id} className="flex items-center gap-2 rounded-lg bg-white/[0.03] p-2 text-sm"><input type="checkbox" checked={subtask.done} onChange={() => updateTask(selected.id, { subtasks: (selected.subtasks ?? []).map((item) => item.id === subtask.id ? { ...item, done: !item.done } : item) })} className="accent-violet-500" /><span className={subtask.done ? "text-muted-foreground line-through" : ""}>{subtask.text}</span></label>)}</div>
            <form className="mt-2 flex gap-2" onSubmit={(event) => { event.preventDefault(); addSubtask(); }}><input aria-label="New subtask" value={subtaskDraft} onChange={(event) => setSubtaskDraft(event.target.value)} placeholder="Add a small step…" className="min-w-0 flex-1 rounded-lg border bg-background px-2 py-1.5 text-xs" /><Button size="sm" type="submit" disabled={!subtaskDraft.trim()}>Add step</Button></form>
          </div>
        </article>
      ) : (
        <div className="max-h-[50vh] space-y-2 overflow-y-auto overscroll-contain rounded-xl border p-2">
          <p className="px-1 text-[11px] text-muted-foreground">Saved tasks · select a numbered title to open it</p>
          {visible.map((task, index) => {
            const priority = task.priority ?? "medium";
            const border = priority === "high" ? "border-l-rose-400" : priority === "low" ? "border-l-slate-500" : "border-l-purple-500";
            const due = dueLabel(task.dueDate);
            const subDone = (task.subtasks ?? []).filter((item) => item.done).length;
            return <div key={task.id} onTouchStart={(event) => { touchStartX.current = event.changedTouches[0]?.clientX ?? null; }} onTouchEnd={(event) => { const start = touchStartX.current; touchStartX.current = null; if (start === null) return; const delta = (event.changedTouches[0]?.clientX ?? start) - start; if (delta < -65) deleteTask(task); else if (delta > 65) pinTask(task); }} className={`flex items-center gap-2 rounded-lg border border-white/[0.06] border-l-[3px] ${border} bg-[#16161e] px-2.5 py-2 transition-opacity ${task.done ? "opacity-55" : ""}`}>
              <input type="checkbox" aria-label={`Complete ${task.text}`} checked={task.done} onChange={() => toggleDone(task.id)} className="accent-violet-500" />
              <button type="button" onClick={() => setSelectedId(task.id)} className="min-w-0 flex-1 text-left">
                <span className={`block truncate text-sm font-medium ${task.done ? "text-muted-foreground line-through" : ""}`}>{index + 1}. {task.text}</span>
                <span className="mt-1 flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
                  <span className={`rounded-full px-1.5 py-0.5 ${priority === "high" ? "bg-rose-500/15 text-rose-300" : priority === "low" ? "bg-slate-500/20 text-slate-300" : "bg-purple-500/15 text-purple-300"}`}>{priority}</span>
                  {due && <span className={`rounded-full px-1.5 py-0.5 ${due.style}`}>{due.label}{task.dueTime ? ` · ${task.dueTime}` : ""}</span>}
                  {task.tag && <span className="rounded-full bg-muted px-1.5 py-0.5">#{task.tag}</span>}
                  {task.sourceNoteId && <span className="rounded-full bg-violet-500/10 px-1.5 py-0.5 text-violet-300">📝 From Note</span>}
                  {(task.subtasks ?? []).length > 0 && <span>{subDone}/{task.subtasks!.length} steps</span>}
                  {task.pinned && <span className="text-amber-300">📌 Focus</span>}
                </span>
              </button>
              <button type="button" aria-label={task.pinned ? "Unpin task" : "Pin task"} onClick={() => pinTask(task)} className="rounded-md px-1 text-xs text-muted-foreground">{task.pinned ? "📌" : "⋮⋮"}</button>
              <input aria-label="Reschedule task" type="date" value={task.dueDate ?? ""} onChange={(event) => updateTask(task.id, { dueDate: event.target.value || undefined })} className="w-7 cursor-pointer rounded bg-transparent text-[0px] opacity-70" />
            </div>;
          })}
          {filter === "all" && !active.length && <p className="p-6 text-center text-sm text-muted-foreground">All clear. Add your next task above.</p>}
          {!visible.length && <p className="p-5 text-center text-xs text-muted-foreground">No tasks in this view.</p>}
        </div>
      )}
      <div className="overflow-hidden rounded-xl border">
        <button type="button" onClick={() => setCompletedOpen((value) => !value)} className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-semibold"><span>Completed ({doneCount})</span><span>{completedOpen ? "▴" : "▾"}</span></button>
        {completedOpen && <div className="max-h-40 space-y-1 overflow-y-auto border-t p-2">{tasks.filter((task) => task.done).map((task) => <div key={task.id} className="flex items-center gap-2 rounded-lg bg-muted/40 px-2 py-1.5 text-xs"><button type="button" onClick={() => toggleDone(task.id)} aria-label="Reopen task">✓</button><button type="button" onClick={() => setSelectedId(task.id)} className="min-w-0 flex-1 truncate text-left line-through text-muted-foreground">{task.text}</button><button type="button" onClick={() => deleteTask(task)} className="px-1 text-muted-foreground" aria-label="Delete completed task">×</button></div>)}</div>}
      </div>
      <p className="text-center text-[10px] text-muted-foreground">Swipe left to delete (Undo) · swipe right to pin · set due date and time in task details.</p>
    </div>
  );
}
