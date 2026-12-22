import { Link } from "@tanstack/react-router";
import { Plus, Sparkles } from "lucide-react";

export type CreatorRailPerson = {
  id: string;
  display_name: string | null;
  handle: string;
  avatar_url: string | null;
  account_type: string | null;
};

export function CreatorDiscoveryRail({ people, loading, currentUserId }: {
  people: CreatorRailPerson[];
  loading: boolean;
  currentUserId?: string;
}) {
  const creators = people.filter((person) => person.id !== currentUserId).slice(0, 12);

  return (
    <section aria-label="Discover creators" data-testid="creator-discovery-rail"
      className="mb-3 overflow-hidden rounded-[18px] border border-white/[0.09] bg-[linear-gradient(110deg,rgba(139,92,246,.12),rgba(10,12,24,.94)_48%,rgba(34,211,238,.08))] px-3 py-3 shadow-lg backdrop-blur-xl">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-cyan-300/20 bg-cyan-300/10 text-cyan-200"><Sparkles className="h-3.5 w-3.5" /></span>
          <div className="min-w-0"><h2 className="text-[11px] font-extrabold uppercase tracking-[.14em] text-white">Creator orbit</h2><p className="text-[9px] text-slate-400">People worth discovering on NEXORA</p></div>
        </div>
        <Link to="/explore" className="shrink-0 text-[10px] font-bold text-cyan-300 hover:text-white">Explore all →</Link>
      </div>
      <div className="no-scrollbar flex min-w-0 gap-3 overflow-x-auto pb-1">
        {loading ? Array.from({ length: 6 }, (_, index) => <div key={index} className="flex w-[66px] shrink-0 flex-col items-center gap-1.5"><div className="h-[58px] w-[58px] animate-pulse rounded-full bg-white/10" /><span className="h-2 w-12 animate-pulse rounded bg-white/10" /></div>) :
          <>
            <Link to="/create" className="flex w-[66px] shrink-0 flex-col items-center gap-1.5" aria-label="Create a post">
              <span className="grid h-[58px] w-[58px] place-items-center rounded-full border border-cyan-300/50 bg-cyan-300/10 text-cyan-200 shadow-[0_0_18px_rgba(34,211,238,.12)]"><Plus className="h-6 w-6" /></span>
              <span className="max-w-full truncate text-[9px] font-semibold text-slate-300">Your post</span>
            </Link>
            {creators.map((person) => <Link key={person.id} to="/profile" search={{ handle: person.handle } as never}
              className="group flex w-[66px] shrink-0 flex-col items-center gap-1.5" aria-label={`View ${person.display_name || person.handle} profile`}>
              <span className="rounded-full bg-gradient-to-br from-violet-500 via-fuchsia-500 to-cyan-400 p-[2px] shadow-[0_0_16px_rgba(168,85,247,.18)] transition group-hover:scale-105">
                <span className="grid h-[54px] w-[54px] place-items-center overflow-hidden rounded-full border-2 border-[#090b16] bg-slate-900">
                  {person.avatar_url ? <img src={person.avatar_url} alt="" loading="lazy" className="h-full w-full object-cover" /> :
                    <span className="text-base font-black text-cyan-100">{(person.display_name || person.handle).slice(0, 1).toUpperCase()}</span>}
                </span>
              </span>
              <span className="w-full truncate text-center text-[9px] font-semibold text-slate-300 group-hover:text-white">{(person.display_name || person.handle).split(" ")[0]}</span>
            </Link>)}
            {!creators.length && <p className="py-4 text-[10px] text-slate-500">New creators will appear here as they join.</p>}
          </>}
      </div>
    </section>
  );
}
