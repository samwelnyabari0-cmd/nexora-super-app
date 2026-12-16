import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { setStoryCloseFriend, setStoryHiddenUser } from "@/lib/story-service";

type DirectoryUser = { id: string; display_name: string; handle: string; avatar_url: string | null };

type Props = {
  userId: string;
  hiddenUserIds: string[];
  onHiddenUserIdsChange: (ids: string[]) => void;
};

export function StoryAudienceManager({ userId, hiddenUserIds, onHiddenUserIdsChange }: Props) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<DirectoryUser[]>([]);
  const [closeFriendIds, setCloseFriendIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const [{ data: closeFriends, error: closeError }, { data: hiddenUsers, error: hiddenError }] = await Promise.all([
        (supabase as any).from("story_close_friends").select("friend_id").eq("owner_id", userId),
        (supabase as any).from("story_hidden_users").select("hidden_user_id").eq("owner_id", userId),
      ]);
      if (!active) return;
      if (closeError || hiddenError) {
        console.warn("Story audience lists could not be loaded:", closeError ?? hiddenError);
        return;
      }
      setCloseFriendIds((closeFriends ?? []).map((row: { friend_id: string }) => row.friend_id));
      onHiddenUserIdsChange((hiddenUsers ?? []).map((row: { hidden_user_id: string }) => row.hidden_user_id));
    };
    void load();
    return () => { active = false; };
  }, [userId, onHiddenUserIdsChange]);

  useEffect(() => {
    const cleanQuery = query.trim();
    if (cleanQuery.length < 2) { setResults([]); return; }
    let active = true;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const { data, error } = await (supabase as any).rpc("search_directory", { q: cleanQuery });
        if (error) throw error;
        if (active) setResults((data ?? []).filter((person: DirectoryUser) => person.id !== userId));
      } catch (error) {
        if (active) toast.error(error instanceof Error ? error.message : "Could not search accounts.");
      } finally {
        if (active) setLoading(false);
      }
    }, 300);
    return () => { active = false; window.clearTimeout(timer); };
  }, [query, userId]);

  const toggleCloseFriend = async (person: DirectoryUser) => {
    const enabled = !closeFriendIds.includes(person.id);
    setBusyId(person.id);
    try {
      await setStoryCloseFriend(supabase, userId, person.id, enabled);
      setCloseFriendIds((current) => enabled ? [...current, person.id] : current.filter((id) => id !== person.id));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update Close Friends.");
    } finally { setBusyId(null); }
  };

  const toggleHidden = async (person: DirectoryUser) => {
    const hidden = !hiddenUserIds.includes(person.id);
    setBusyId(person.id);
    try {
      await setStoryHiddenUser(supabase, userId, person.id, hidden);
      onHiddenUserIdsChange(hidden ? [...hiddenUserIds, person.id] : hiddenUserIds.filter((id) => id !== person.id));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update Story privacy.");
    } finally { setBusyId(null); }
  };

  return <section className="space-y-2 rounded-2xl border p-3">
    <div><h3 className="text-sm font-semibold">Close Friends & hidden accounts</h3><p className="text-xs text-muted-foreground">{closeFriendIds.length} Close Friends · {hiddenUserIds.length} hidden from your Stories</p></div>
    <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search Nexora accounts by name or @handle" className="w-full rounded-xl border bg-background px-3 py-2 text-sm" />
    {loading && <p className="text-xs text-muted-foreground">Searching…</p>}
    {results.map((person) => <div key={person.id} className="flex items-center gap-2 border-t pt-2">
      {person.avatar_url ? <img src={person.avatar_url} alt="" className="h-8 w-8 rounded-full object-cover" /> : <span className="grid h-8 w-8 place-items-center rounded-full bg-muted text-xs font-semibold">{person.handle.slice(0, 1).toUpperCase()}</span>}
      <div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold">{person.display_name}</p><p className="truncate text-[11px] text-muted-foreground">@{person.handle}</p></div>
      <Button type="button" size="sm" variant={closeFriendIds.includes(person.id) ? "default" : "outline"} disabled={busyId === person.id} onClick={() => void toggleCloseFriend(person)}>{closeFriendIds.includes(person.id) ? "Close Friend ✓" : "Add Close Friend"}</Button>
      <Button type="button" size="sm" variant={hiddenUserIds.includes(person.id) ? "destructive" : "ghost"} disabled={busyId === person.id} onClick={() => void toggleHidden(person)}>{hiddenUserIds.includes(person.id) ? "Hidden" : "Hide"}</Button>
    </div>)}
    {query.trim().length >= 2 && !loading && results.length === 0 && <p className="text-xs text-muted-foreground">No matching accounts found.</p>}
  </section>;
}
