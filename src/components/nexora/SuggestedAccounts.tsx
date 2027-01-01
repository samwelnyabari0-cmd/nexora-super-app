import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Sparkles, UserPlus, X } from "lucide-react";
import { Avatar } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";
import { getBlockedUserIds } from "@/lib/user-blocks";
import { useSocialGraph } from "@/features/social/useSocialGraph";

type SuggestedPerson = {
  id: string;
  display_name: string | null;
  handle: string;
  avatar_url: string | null;
  account_type: string | null;
  private_profile: boolean;
};

export function SuggestedAccounts({ variant = "strip" }: { variant?: "strip" | "list" }) {
  const { user } = useSession();
  const [people, setPeople] = useState<SuggestedPerson[]>([]);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [blockRefreshKey, setBlockRefreshKey] = useState(0);

  useEffect(() => {
    const refreshAfterBlockChange = () => setBlockRefreshKey((current) => current + 1);
    window.addEventListener("nexora:user-blocks-updated", refreshAfterBlockChange);
    return () => window.removeEventListener("nexora:user-blocks-updated", refreshAfterBlockChange);
  }, []);

  useEffect(() => {
    let active = true;
    if (!user?.id) {
      setPeople([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(false);
    void (async () => {
      const [directory, followed, blockedIds] = await Promise.all([
        (supabase as any).rpc("get_discoverable_profiles", { p_query: null, p_limit: 60 }),
        (supabase as any).from("follows").select("following_id").eq("follower_id", user.id).limit(500),
        getBlockedUserIds().catch(() => []),
      ]);
      if (!active) return;
      if (directory.error || followed.error) {
        console.error("Could not load suggested accounts:", directory.error ?? followed.error);
        setError(true);
        setPeople([]);
      } else {
        const followingIds = new Set((followed.data ?? []).map((row: { following_id: string }) => row.following_id));
        const blocked = new Set(blockedIds);
        const eligible = (directory.data ?? []).filter((person: SuggestedPerson) =>
          person.id !== user.id &&
          !followingIds.has(person.id) &&
          !blocked.has(person.id) &&
          person.private_profile !== true &&
          person.handle?.trim()
        );
        setPeople(eligible.slice(0, 24));
      }
      setLoading(false);
    })();
    return () => { active = false; };
  }, [user?.id, blockRefreshKey]);

  const visible = useMemo(() => people.filter((person) => !dismissed.includes(person.id)), [people, dismissed]);
  if (!user) return null;
  if (!loading && !error && visible.length === 0) return null;

  return (
    <section className={variant === "strip"
      ? "overflow-hidden rounded-2xl border border-violet-500/20 bg-gradient-to-br from-violet-500/[0.08] via-card to-fuchsia-500/[0.06] p-3 sm:p-4"
      : "space-y-3"}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-bold">
            <span className="grid h-7 w-7 place-items-center rounded-full bg-violet-500/15 text-violet-500">
              <Sparkles className="h-4 w-4" />
            </span>
            Suggested accounts
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">Discover people you haven’t followed yet.</p>
        </div>
        {variant === "strip" && <Link to="/explore" className="shrink-0 text-xs font-semibold text-primary">See all</Link>}
      </div>
      {loading ? (
        <p className="py-4 text-center text-xs text-muted-foreground">Finding creators for you…</p>
      ) : error ? (
        <div className="py-3 text-center">
          <p className="text-xs text-muted-foreground">Suggestions are temporarily unavailable.</p>
          <Button size="sm" variant="ghost" className="mt-1" onClick={() => setDismissed([])}>Try again</Button>
        </div>
      ) : variant === "strip" ? (
        <div className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {visible.slice(0, 10).map((person) => (
            <SuggestedAccountCard key={person.id} person={person} onDismiss={() => setDismissed((current) => [...current, person.id])} compact />
          ))}
        </div>
      ) : (
        <div className="space-y-1">
          {visible.map((person) => (
            <SuggestedAccountCard key={person.id} person={person} onDismiss={() => setDismissed((current) => [...current, person.id])} />
          ))}
        </div>
      )}
    </section>
  );
}

function SuggestedAccountCard({
  person,
  onDismiss,
  compact = false,
}: {
  person: SuggestedPerson;
  onDismiss: () => void;
  compact?: boolean;
}) {
  const graph = useSocialGraph(person.id, { includeCounts: false });
  const name = person.display_name || person.handle;
  async function follow() {
    await graph.toggleFollow();
  }

  if (compact) {
    return (
      <article className="relative flex w-[142px] shrink-0 snap-start flex-col items-center rounded-xl border border-border/70 bg-background/85 p-3 text-center shadow-sm">
        <button type="button" onClick={onDismiss} aria-label={`Dismiss suggestion for @${person.handle}`} className="absolute right-1.5 top-1.5 rounded-full p-1 text-muted-foreground hover:bg-muted">
          <X className="h-3.5 w-3.5" />
        </button>
        <Link to="/u/$userId" reloadDocument params={{ userId: person.id }} className="mt-1 flex flex-col items-center gap-2">
          <span className="rounded-full bg-gradient-to-br from-violet-500 via-fuchsia-500 to-cyan-400 p-[2px]">
            <Avatar name={name} src={person.avatar_url} size={56} storyUserId={person.id} />
          </span>
          <span className="w-full truncate text-xs font-semibold">{name}</span>
          <span className="w-full truncate text-[10px] text-muted-foreground">@{person.handle}</span>
        </Link>
        <Button size="sm" variant={graph.isFollowing ? "outline" : "default"} className="mt-3 h-8 w-full rounded-full text-xs" disabled={graph.loading} onClick={() => void follow()}>
          <UserPlus className="mr-1 h-3.5 w-3.5" /> {graph.isFollowing ? "Following" : graph.isPending ? "Requested" : "Follow"}
        </Button>
      </article>
    );
  }

  return (
    <article className="flex min-w-0 items-center gap-3 rounded-xl border border-border/60 bg-card/70 p-3">
      <Link to="/u/$userId" reloadDocument params={{ userId: person.id }} className="shrink-0 rounded-full bg-gradient-to-br from-violet-500 via-fuchsia-500 to-cyan-400 p-[2px]">
        <Avatar name={name} src={person.avatar_url} size={44} storyUserId={person.id} />
      </Link>
      <Link to="/u/$userId" reloadDocument params={{ userId: person.id }} className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{name}</span>
        <span className="block truncate text-xs text-muted-foreground">@{person.handle}</span>
        <span className="mt-0.5 block text-[10px] text-muted-foreground">{person.account_type === "creator" ? "Creator to discover" : "Suggested for you"}</span>
      </Link>
      <Button size="sm" variant={graph.isFollowing ? "outline" : "default"} className="shrink-0 rounded-full" disabled={graph.loading} onClick={() => void follow()}>
        <UserPlus className="mr-1 h-3.5 w-3.5" /> {graph.isFollowing ? "Following" : graph.isPending ? "Requested" : "Follow"}
      </Button>
      <button type="button" onClick={onDismiss} aria-label={`Dismiss suggestion for @${person.handle}`} className="shrink-0 rounded-full p-1.5 text-muted-foreground hover:bg-muted">
        <X className="h-4 w-4" />
      </button>
    </article>
  );
}
