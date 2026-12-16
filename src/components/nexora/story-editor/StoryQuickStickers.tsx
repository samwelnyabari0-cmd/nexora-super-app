import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import type { StoryOverlay } from "@/lib/story-editor";

type DirectoryUser = { id: string; handle: string; display_name: string };

type Props = { onAdd: (overlay: StoryOverlay) => void };

export function StoryQuickStickers({ onAdd }: Props) {
  const [location, setLocation] = useState("");
  const [mentionQuery, setMentionQuery] = useState("");
  const [people, setPeople] = useState<DirectoryUser[]>([]);

  useEffect(() => {
    const query = mentionQuery.trim();
    if (query.length < 2) { setPeople([]); return; }
    let active = true;
    const timer = window.setTimeout(async () => {
      const { data, error } = await (supabase as any).rpc("search_directory", { q: query });
      if (!error && active) setPeople((data ?? []) as DirectoryUser[]);
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [mentionQuery]);

  const add = (type: StoryOverlay["type"], text: string, mentionUserId?: string) => {
    onAdd({
      id: crypto.randomUUID(),
      type,
      text,
      x: 0.5,
      y: 0.5,
      scale: 1,
      rotation: 0,
      font: type === "emoji" ? "modern" : "strong",
      color: "#ffffff",
      background: type === "emoji" ? "transparent" : "rgba(0,0,0,.4)",
      ...(mentionUserId ? { mentionUserId } : {}),
    });
  };

  return <section className="space-y-2 rounded-2xl border p-3">
    <h3 className="text-sm font-semibold">Quick stickers</h3>
    <div className="flex flex-wrap gap-2">{["❤️", "😂", "🔥", "✨", "🎉", "😍", "👏", "💯"].map((emoji) => <button key={emoji} type="button" onClick={() => add("emoji", emoji)} className="grid h-10 w-10 place-items-center rounded-xl bg-muted text-xl">{emoji}</button>)}<Button type="button" size="sm" variant="outline" onClick={() => add("text", new Date().toLocaleString())}>Date & time</Button></div>
    <div className="flex gap-2"><input value={location} onChange={(event) => setLocation(event.target.value)} maxLength={100} placeholder="Add a location sticker" className="min-w-0 flex-1 rounded-xl border bg-background px-3 py-2 text-xs" /><Button type="button" size="sm" variant="secondary" disabled={!location.trim()} onClick={() => { add("location", "📍 " + location.trim()); setLocation(""); }}>Add</Button></div>
    <div className="space-y-1"><input value={mentionQuery} onChange={(event) => setMentionQuery(event.target.value)} placeholder="Find someone to @mention" className="w-full rounded-xl border bg-background px-3 py-2 text-xs" />{people.slice(0, 5).map((person) => <button key={person.id} type="button" onClick={() => { add("mention", "@" + person.handle, person.id); setMentionQuery(""); setPeople([]); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-muted"><span className="font-semibold">{person.display_name}</span><span className="text-muted-foreground">@{person.handle}</span></button>)}</div>
  </section>;
}
