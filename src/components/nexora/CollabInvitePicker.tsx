import { useRef, useState } from "react";
import { Check, Search, UserPlus, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

type Candidate = { id: string; handle: string | null; display_name: string | null; avatar_url: string | null };

export function CollabInvitePicker({
  userId,
  selectedIds,
  onChange,
  excludeIds = [],
  maxSelected = 5,
}: {
  userId: string;
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  excludeIds?: string[];
  maxSelected?: number;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Candidate[]>([]);
  const [selectedCandidates, setSelectedCandidates] = useState<Record<string, Candidate>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const searchRequest = useRef(0);

  async function searchAccounts() {
    const term = query.trim().replace(/^@+/, "");
    if (!term) { searchRequest.current += 1; setResults([]); setLoading(false); setError(""); return; }
    const requestId = ++searchRequest.current;
    setLoading(true);
    setError("");
    if (term.length < 2) {
      setResults([]);
      setLoading(false);
      setError("Enter at least 2 characters to search.");
      return;
    }
    // Use the privacy-aware directory RPC. Direct profiles SELECT is restricted
    // by RLS to the signed-in user's own row, so it cannot power account search.
    const { data, error: searchError } = await (supabase as any)
      .rpc("search_directory", { q: term });
    if (requestId !== searchRequest.current) return;
    setLoading(false);
    if (searchError) { setResults([]); setError("Could not search accounts. Please try again."); return; }
    const excluded = new Set([userId, ...excludeIds]);
    const unique = new Map<string, Candidate>();
    for (const candidate of (data ?? []) as Candidate[]) {
      if (candidate.id && !excluded.has(candidate.id)) unique.set(candidate.id, candidate);
    }
    setResults([...unique.values()]);
  }

  function toggle(id: string) {
    if (selectedIds.includes(id)) onChange(selectedIds.filter((value) => value !== id));
    else if (selectedIds.length < maxSelected) {
      const candidate = results.find((item) => item.id === id);
      if (candidate) setSelectedCandidates((current) => ({ ...current, [id]: candidate }));
      onChange([...selectedIds, id]);
    }
  }

  return (
    <section className="space-y-3 rounded-xl border bg-card p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold"><UserPlus className="h-4 w-4 text-primary" /> Invite collaborators</div>
        <span className="text-xs text-muted-foreground">{selectedIds.length}/{maxSelected === Number.POSITIVE_INFINITY ? "∞" : maxSelected} selected</span>
      </div>
      <div className="flex gap-2">
        <input value={query} onChange={(event) => { searchRequest.current += 1; setLoading(false); setResults([]); setError(""); setQuery(event.target.value); }} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void searchAccounts(); } }} placeholder="Search by @handle" aria-label="Search collaborators" className="min-w-0 flex-1 rounded-lg border bg-background px-3 py-2 text-sm" />
        <Button type="button" size="icon" variant="outline" aria-label="Search accounts" onClick={() => void searchAccounts()} disabled={loading}><Search className="h-4 w-4" /></Button>
      </div>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      {loading && <p className="text-xs text-muted-foreground">Searching accounts…</p>}
      <div className="space-y-1">
        {!loading && !error && query.trim().length >= 2 && results.length === 0 && (
          <p className="px-2 py-3 text-xs text-muted-foreground">No discoverable accounts found. Check the handle and try again.</p>
        )}
        {results.map((candidate) => {
          const selected = selectedIds.includes(candidate.id);
          const disabled = !selected && selectedIds.length >= maxSelected;
          return <button key={candidate.id} type="button" disabled={disabled} onClick={() => toggle(candidate.id)} className="flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-muted disabled:opacity-40">
            {candidate.avatar_url ? <img src={candidate.avatar_url} alt="" className="h-9 w-9 rounded-full object-cover" /> : <span className="grid h-9 w-9 place-items-center rounded-full bg-muted text-sm font-semibold">{(candidate.display_name || candidate.handle || "?").slice(0,1).toUpperCase()}</span>}
            <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{candidate.display_name || candidate.handle || "Nexora user"}</span><span className="block truncate text-xs text-muted-foreground">@{candidate.handle || "user"}</span></span>
            <span className={`grid h-6 w-6 place-items-center rounded-full border ${selected ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/40"}`}>{selected ? <Check className="h-3.5 w-3.5" /> : null}</span>
          </button>;
        })}
      </div>
      {selectedIds.length > 0 && <div className="flex flex-wrap gap-2">{selectedIds.map((id) => <span key={id} className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-1 text-xs text-primary">{selectedCandidates[id]?.handle ? `@${selectedCandidates[id].handle}` : "Selected account"}<button type="button" aria-label="Remove collaborator" onClick={() => onChange(selectedIds.filter((value) => value !== id))}><X className="h-3 w-3" /></button></span>)}</div>}
      <p className="text-[11px] text-muted-foreground">Invitations are sent after you publish. Only accepted collaborators appear as co-authors.</p>
    </section>
  );
}
