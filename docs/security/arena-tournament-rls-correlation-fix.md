# Arena tournament RLS correlation fix — prepared, not applied

Date: 2027-01-02
Project: `pmtoinszybenhdbggctk`

## Confirmed live issue

Read-only catalog inspection found the following live SELECT policy on `public.arena_tournament_matches`:

```sql
USING (
  private.is_arena_tournament_manager(tournament_id)
  OR EXISTS (
    SELECT 1
    FROM public.arena_tournament_entries e
    WHERE e.tournament_id = tournament_id
      AND (...)
  )
)
```

Because `tournament_id` is unqualified inside the subquery and the inner `e` relation also has that column, PostgreSQL resolves both sides to `e.tournament_id`. The predicate is effectively `e.tournament_id = e.tournament_id`, not a correlation to the outer match row.

The live catalog reports:
- RLS enabled on `arena_tournament_matches` and `arena_tournament_teams`.
- Authenticated users have SELECT table privileges and each table has one SELECT policy.
- The match policy is `TO authenticated`; a user who is a participant in any tournament can satisfy the uncorrelated entry test and read match rows from other tournaments.
- The team policy also contains an unqualified `id` comparison (`e.team_id = id`) which resolves to the inner entry's `e.id`, not the outer team row's ID. Its participant branch therefore does not correctly expose a participant's own team row.
- The archived applied payload and active local migration both contain these unqualified comparisons.

This is a live authorization defect, not merely migration text drift. Anonymous access remains blocked by the authenticated-only policies despite broad table ACL bits.

## Forward-only policy correction proposal

Do not run this against production until the migration-history recovery process is approved. Apply as a separately reviewed forward-only migration after the current migration ledger is reconciled.

```sql
DROP POLICY IF EXISTS "Arena matches visible to participants"
  ON public.arena_tournament_matches;

CREATE POLICY "Arena matches visible to participants"
ON public.arena_tournament_matches
FOR SELECT
TO authenticated
USING (
  private.is_arena_tournament_manager(
    public.arena_tournament_matches.tournament_id
  )
  OR EXISTS (
    SELECT 1
    FROM public.arena_tournament_entries AS e
    WHERE e.tournament_id =
      public.arena_tournament_matches.tournament_id
      AND (
        e.player_id = (SELECT auth.uid())
        OR EXISTS (
          SELECT 1
          FROM public.arena_tournament_team_members AS tm
          WHERE tm.team_id = e.team_id
            AND tm.user_id = (SELECT auth.uid())
        )
      )
  )
);

DROP POLICY IF EXISTS "Arena tournament teams visible to participants"
  ON public.arena_tournament_teams;

CREATE POLICY "Arena tournament teams visible to participants"
ON public.arena_tournament_teams
FOR SELECT
TO authenticated
USING (
  private.is_arena_tournament_manager(
    public.arena_tournament_teams.tournament_id
  )
  OR EXISTS (
    SELECT 1
    FROM public.arena_tournament_team_members AS tm
    WHERE tm.team_id = public.arena_tournament_teams.id
      AND tm.user_id = (SELECT auth.uid())
  )
);
```

## Required tests in a disposable Supabase test database

1. A participant in Tournament A cannot read matches belonging only to Tournament B.
2. A solo participant can read their own tournament matches.
3. A team member can read matches for the team’s tournament.
4. A tournament manager can read all matches for their managed tournament, but not unrelated tournaments.
5. A team member can read their own team row.
6. A participant in another team cannot read that team row.
7. Anonymous users cannot read matches or teams.
8. Existing match-result submission/review, bracket advancement, and manager workflows continue to work.
9. Confirm the policy expressions reference the outer table columns explicitly in `pg_policies`.

## Safety

This is a reviewed proposal only. No production DDL, policy, grant, data, or migration-history change was made. Do not copy it into the active migration directory or execute it until the migration ledger and recovery procedure are reconciled.
