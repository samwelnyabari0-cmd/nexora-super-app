import { Grid3X3, PlaySquare, ShoppingBag, Users, Video } from "lucide-react";

export type PublicProfileTab = "grid" | "reels" | "videos" | "collabs" | "store" | "communities";
type PublicProfileTabChange = React.Dispatch<React.SetStateAction<PublicProfileTab>>;

const TABS = [
  { id: "grid", label: "Posts", Icon: Grid3X3 },
  { id: "reels", label: "Reels", Icon: PlaySquare },
  { id: "videos", label: "Videos", Icon: Video },
  { id: "collabs", label: "Collabs", Icon: Users },
  { id: "store", label: "Store", Icon: ShoppingBag },
  { id: "communities", label: "Communities", Icon: Users },
] as const;

export function PublicProfileTabs({
  activeTab,
  onChange,
}: {
  activeTab: PublicProfileTab;
  onChange: PublicProfileTabChange;
}) {
  return (
    <nav
      aria-label="Profile content"
      role="tablist"
      className="sticky top-12 z-20 grid h-11 grid-cols-6 border-y border-slate-800/80 bg-gradient-to-r from-slate-950/95 via-indigo-950/90 to-slate-950/95 px-1 shadow-[0_8px_24px_rgba(2,6,23,0.2)] backdrop-blur-xl"
    >
      {TABS.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={activeTab === id}
          onClick={() => onChange(id)}
          className={`inline-flex min-w-0 items-center justify-center gap-1 border-b-2 px-0.5 py-2 text-[12px] font-semibold leading-none transition-colors ${
            activeTab === id
              ? "border-fuchsia-400 text-white drop-shadow-[0_0_8px_rgba(217,70,239,0.45)]"
              : "border-transparent text-slate-400 hover:text-slate-200"
          }`}
        >
          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate">{label}</span>
        </button>
      ))}
    </nav>
  );
}
