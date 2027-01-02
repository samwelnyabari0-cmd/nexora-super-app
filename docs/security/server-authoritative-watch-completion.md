# Server-authoritative media watch and completion proposal

Date: 2027-01-02
Project: pmtoinszybenhdbggctk

## Status and production safety

This is a forward-only design proposal. It is **not applied** and must not be added to the active migration directory until migration-history recovery is approved and the disposable-database test suite passes.

The current UI change in PR #729 removed ordinary client-side completion RPC calls, but it did not secure the live database entry points. The current record_nexora_post_watch(uuid,integer,integer,boolean) function remains executable by authenticated users and accepts client-supplied watch seconds and a completion flag. record_nexora_post_completion(uuid) is also authenticated-executable and increments completion metrics without proving playback.

## Current live boundary

Read-only catalog inspection confirmed:

- public.user_media_post_watch_signals has RLS enabled. Authenticated clients have SELECT only; they have no direct INSERT, UPDATE, or DELETE table privilege.
- public.user_media_post_completions has RLS enabled and an authenticated own-row SELECT policy. Its table ACL includes write bits, but no INSERT/UPDATE/DELETE policies exist, so direct client row writes are blocked by RLS under the inspected policy state.
- Both SECURITY DEFINER RPCs remain executable by authenticated users.
- public.user_media_posts.duration_seconds exists and is the authoritative duration field for the post.

Therefore, the primary completion-integrity bypass is through the callable SECURITY DEFINER RPCs, not direct table writes.

## Required architecture

### 1. Authenticated session start

Add a server-side watch-session start operation:

1. The Edge Function verifies the Supabase access token and obtains the user ID from the verified JWT. Never accept a user ID from the request body.
2. The function loads the post and its visibility/access rules using the authenticated identity.
3. It reads duration_seconds from public.user_media_posts; it does not accept duration from the client.
4. It creates a server-generated session UUID and a random nonce, storing the user, post, duration snapshot, start time, last heartbeat time, last accepted position, accumulated eligible elapsed time, replay counter, and completion state in a private table.
5. It returns only the opaque session identifier and a short-lived signed session token. The server retains the authoritative session state.

### 2. Heartbeat validation

The heartbeat endpoint accepts a session token and reported playback position, not watch seconds or a completion boolean.

The server must:

- Verify the signed session token and match its subject to the authenticated JWT user.
- Lock the session row to serialize concurrent heartbeats.
- Reject expired, completed, revoked, or mismatched sessions.
- Compute elapsed time from server timestamps; never add a client-supplied number of seconds.
- Require monotonic position progression, with small tolerance for buffering and seek jitter.
- Reject position jumps faster than wall-clock elapsed time permits, accounting for an explicitly supported playback-rate ceiling.
- Cap each heartbeat's contribution by server-measured elapsed time and the remaining duration.
- Deduplicate replayed heartbeat IDs and reject stale/reordered heartbeats.
- Rate-limit per user, post, and session.
- Keep concurrent sessions from double-counting the same user/post viewing interval.

A client can still simulate a plausible real-time session. These checks prevent impossible speed-ups and forged completion flags; they do not prove that a human paid attention to every frame or defeat a sophisticated real-time bot.

### 3. Server-derived completion

The server derives completion from the authoritative post duration and accumulated eligible elapsed time/position. The completion threshold should be a product constant (initial proposal: 90% of duration, with a documented minimum-duration policy), never a client parameter.

On completion:

- Insert one completion record under a unique (user_id, post_id) or equivalent idempotency key.
- Increment the post completion aggregate exactly once in the same transaction.
- Mark the session completed and reject further completion attempts.
- Preserve legitimate replay counting separately from unique completion counting.
- Use a row lock or unique constraint to prevent concurrent sessions from incrementing twice.

If the duration is missing, zero, or invalid, the server must not infer completion from a client flag. Define a safe short-media policy explicitly before release.

### 4. RPC and table boundary

The recovery migration should:

- Revoke EXECUTE on record_nexora_post_watch(uuid,integer,integer,boolean) from PUBLIC, anon, and authenticated.
- Revoke EXECUTE on record_nexora_post_completion(uuid) from PUBLIC, anon, and authenticated.
- Keep the legacy functions only if a server-side compatibility path needs them; otherwise replace them with service-role-only internal functions or remove them in a separately reviewed later migration.
- Create a private watch-session table with no Data API grants. RLS should be enabled as defense in depth; browser clients must not write session rows.
- Expose only narrowly scoped internal functions to service_role for start/heartbeat/complete state transitions. Each function must use a pinned empty search path and schema-qualified object names.
- Keep completion table writes inside the trusted transaction path. Do not re-open direct client INSERT or UPDATE policies.
- Preserve existing user-visible read policies for a user's own watch/completion history.

The Edge Function must use the service key only on the server. It must not accept a service key, user ID, watch duration, or completion boolean from the client.

## Regression tests required before release

1. Anonymous calls to both legacy RPCs are denied.
2. Authenticated direct calls to both legacy RPCs are denied.
3. Authenticated users cannot insert/update/delete watch signal or completion rows directly.
4. A user cannot start a session for a post they cannot view.
5. The session subject cannot be substituted with another user ID.
6. Client-supplied duration, watch seconds, replay count, and completion booleans are ignored or rejected.
7. Heartbeats cannot add more elapsed time than server time permits.
8. Position jumps, backward positions, stale heartbeat IDs, duplicate heartbeat IDs, and replayed session tokens are handled safely.
9. Concurrent sessions for one user/post cannot double-count elapsed time or completion.
10. Completion is recorded once at the server-derived threshold and not below it.
11. A short or missing-duration post follows the explicit duration policy.
12. Repeated heartbeats after completion cannot increment metrics.
13. Reels, Videos, Explore and cached feeds still render normally; recommendation events use only server-verified completion state.
14. Existing view and replay metrics remain separate from unique completion counts.

## Rollout sequence

1. Recover and validate the canonical migration history.
2. Implement the private session table and service-only transition functions in a forward-only migration.
3. Implement and deploy the authenticated Edge Function.
4. Switch Reels, Videos, and Explore to the session/heartbeat flow.
5. Verify all regression tests on a disposable Supabase project.
6. Revoke the legacy RPC grants in the same approved migration window.
7. Monitor rejected spoof/replay attempts and compare completion metrics before enabling completion-weighted recommendation ranking.

## Safety note

No live RPC grants, tables, functions, triggers, or completion data were changed while preparing this proposal. The current client-side removal from PR #729 is a useful reduction in normal-client calls, but server-authoritative completion remains unfinished until this proposal is implemented and tested.
