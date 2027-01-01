import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { Ban, ChevronLeft, ShieldCheck, UserRoundX } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { getBlockedUserIds, unblockUser } from "@/lib/user-blocks";
import { useSession } from "@/lib/session";

type BlockedProfile = {
  id: string;
  display_name?: string | null;
  handle?: string | null;
  avatar_url?: string | null;
};

export const Route = createFileRoute("/blocked-accounts")({
  head: () => ({
    meta: [
      { title: "Blocked Accounts | NEXORA" },
      { name: "description", content: "Review and manage accounts you have blocked on NEXORA." },
    ],
  }),
  component: BlockedAccountsPage,
});

function BlockedAccountsPage() {
  const { user } = useSession();
  const [blockedIds, setBlockedIds] = useState<string[]>([]);
  const [profiles, setProfiles] = useState<BlockedProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!user?.id) {
      setBlockedIds([]);
      setProfiles([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const ids = await getBlockedUserIds(true);
      setBlockedIds(ids);
      if (!ids.length) {
        setProfiles([]);
        return;
      }
      const getAuthorProfiles = supabase.rpc as unknown as (
        functionName: string,
        args: { target_user_ids: string[] },
      ) => Promise<{ data: BlockedProfile[] | null; error: { message: string } | null }>;
      const { data, error } = await getAuthorProfiles("get_post_author_profiles", {
        target_user_ids: ids,
      });
      if (error) throw new Error(error.message);
      setProfiles(data ?? []);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load blocked accounts.");
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    window.addEventListener("nexora:user-blocks-updated", refresh);
    return () => window.removeEventListener("nexora:user-blocks-updated", refresh);
  }, [refresh]);

  const handleUnblock = async (id: string) => {
    setBusyId(id);
    try {
      const ids = await unblockUser(id);
      setBlockedIds(ids);
      setProfiles((current) => current.filter((profile) => ids.includes(profile.id)));
      toast.success("Account unblocked.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not unblock this account.");
    } finally {
      setBusyId(null);
    }
  };

  const profileById = new Map(profiles.map((profile) => [profile.id, profile]));

  return (
    <main className="mx-auto min-h-[100dvh] w-full max-w-2xl px-4 py-6 text-foreground">
      <Link to="/settings" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="h-4 w-4" /> Settings
      </Link>
      <header className="mt-6 border-b pb-5">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-red-400/20 bg-red-500/10 text-red-300"><Ban className="h-5 w-5" /></span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Blocked accounts</h1>
            <p className="text-sm text-muted-foreground">{blockedIds.length} blocked</p>
          </div>
        </div>
        <p className="mt-4 text-sm leading-6 text-muted-foreground">Blocked accounts are hidden from your Home, Reels and Videos feeds, and new direct messages are prevented. This does not yet disable every interaction on profile or comment surfaces; existing messages and copies already downloaded may remain. You can unblock an account at any time.</p>
      </header>

      {!user ? (
        <div className="mt-8 rounded-2xl border p-5 text-sm text-muted-foreground">Sign in to manage blocked accounts.</div>
      ) : loading ? (
        <div className="mt-8 flex items-center gap-2 text-sm text-muted-foreground"><ShieldCheck className="h-4 w-4 animate-pulse" />Loading your block list…</div>
      ) : blockedIds.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-dashed p-8 text-center">
          <UserRoundX className="mx-auto h-8 w-8 text-muted-foreground" />
          <h2 className="mt-3 font-semibold">No blocked accounts</h2>
          <p className="mt-1 text-sm text-muted-foreground">When you block an account from a post, it will appear here.</p>
        </div>
      ) : (
        <div className="mt-5 divide-y divide-border rounded-2xl border">
          {blockedIds.map((id) => {
            const profile = profileById.get(id);
            const label = profile?.display_name || profile?.handle || "NEXORA member";
            return (
              <div key={id} className="flex items-center gap-3 p-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-sm font-semibold">
                  {profile?.avatar_url ? <img src={profile.avatar_url} alt="" className="h-full w-full object-cover" /> : label.slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{label}</p>
                  <p className="truncate text-xs text-muted-foreground">{profile?.handle ? "@" + profile.handle : id.slice(0, 8)}</p>
                </div>
                <Button size="sm" variant="outline" disabled={busyId === id} onClick={() => void handleUnblock(id)}>
                  {busyId === id ? "Unblocking…" : "Unblock"}
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}
