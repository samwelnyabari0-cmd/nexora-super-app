import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Plus, Sparkles } from "lucide-react";

export type CreatorRailPerson = {
  id: string;
  display_name: string | null;
  handle: string;
  avatar_url: string | null;
  account_type: string | null;
};

const ORBIT_SIZE = 64;
const RING_WIDTH = 2.5;
const ORBIT_GAP = 3;
const ORBIT_COLUMN_WIDTH = ORBIT_SIZE + 12;
const AVATAR_SIZE = ORBIT_SIZE - (RING_WIDTH + ORBIT_GAP) * 2;

function OrbitAvatarFace({ name, imageUrl, isAdd = false }: {
  name: string;
  imageUrl?: string | null;
  isAdd?: boolean;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const initials = name.split(" ").map((part) => part[0]).slice(0, 2).join("").toUpperCase();

  return (
    <span
      data-testid="creator-orbit-face"
      className="flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#25203b] text-[#f3f0ff]"
      style={{ width: AVATAR_SIZE, height: AVATAR_SIZE, fontSize: 20, fontWeight: 700, lineHeight: 1 }}
    >
      {imageUrl && !imageFailed ? (
        <img
          src={imageUrl}
          alt={name}
          loading="lazy"
          onError={() => setImageFailed(true)}
          className="block h-full w-full rounded-full object-cover"
        />
      ) : (
        <span aria-hidden>{isAdd ? "+" : initials}</span>
      )}
    </span>
  );
}

function CreatorOrbitItem({ person }: { person: CreatorRailPerson }) {
  const name = person.display_name || person.handle;

  return (
    <Link
      to="/u/$userId"
      params={{ userId: person.id }}
      className="group flex w-[76px] shrink-0 flex-col items-center gap-2"
      aria-label={`View ${name} profile`}
      data-testid="creator-orbit-column"
      style={{ width: ORBIT_COLUMN_WIDTH, flexShrink: 0 }}
    >
      <span
        data-testid="creator-orbit-ring"
        className="flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 via-fuchsia-500 to-cyan-400 shadow-[0_0_16px_rgba(168,85,247,.18)] transition group-hover:scale-[1.03]"
        style={{ width: ORBIT_SIZE, height: ORBIT_SIZE, flex: `0 0 ${ORBIT_SIZE}px`, padding: RING_WIDTH, boxSizing: "border-box" }}
      >
        <span
          className="flex h-full w-full items-center justify-center rounded-full bg-[#090b16]"
          style={{ padding: ORBIT_GAP, boxSizing: "border-box" }}
        >
          <OrbitAvatarFace name={name} imageUrl={person.avatar_url} />
        </span>
      </span>
      <span className="w-full truncate text-center text-[9px] font-semibold text-slate-300 group-hover:text-white" title={name}>
        {name.split(" ")[0]}
      </span>
    </Link>
  );
}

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
        {loading ? Array.from({ length: 6 }, (_, index) => (
          <div key={index} data-testid="creator-orbit-column" className="flex w-[76px] shrink-0 flex-col items-center gap-2" style={{ width: ORBIT_COLUMN_WIDTH, flexShrink: 0 }}>
            <div data-testid="creator-orbit-ring" className="shrink-0 animate-pulse rounded-full bg-white/10" style={{ width: ORBIT_SIZE, height: ORBIT_SIZE, flex: `0 0 ${ORBIT_SIZE}px` }} />
            <span className="h-2 w-12 animate-pulse rounded bg-white/10" />
          </div>
        )) : (
          <>
            <Link to="/create" className="flex w-[76px] shrink-0 flex-col items-center gap-2" aria-label="Create a post"
              data-testid="creator-orbit-column" style={{ width: ORBIT_COLUMN_WIDTH, flexShrink: 0 }}>
              <span data-testid="creator-orbit-ring" className="flex shrink-0 items-center justify-center rounded-full border border-[#51466f] bg-[#3a325c] text-cyan-200"
                style={{ width: ORBIT_SIZE, height: ORBIT_SIZE, flex: `0 0 ${ORBIT_SIZE}px`, padding: RING_WIDTH, boxSizing: "border-box" }}>
                <span className="flex h-full w-full items-center justify-center rounded-full bg-[#25203b]" style={{ padding: ORBIT_GAP, boxSizing: "border-box" }}>
                  <OrbitAvatarFace name="Your post" isAdd />
                </span>
              </span>
              <span className="w-full truncate text-center text-[9px] font-semibold text-slate-300">Your post</span>
            </Link>
            {creators.map((person) => <CreatorOrbitItem key={person.id} person={person} />)}
            {!creators.length && <p className="py-4 text-[10px] text-slate-500">New creators will appear here as they join.</p>}
          </>
        )}
      </div>
    </section>
  );
}
