# Watch completion integrity — client-side containment

Date: 2027-01-02

## Change

The Reels route, Videos route, and shared PostCard video handler no longer submit a completion claim when the browser reaches 90% of the media duration. They no longer call `record_nexora_post_completion` directly.

The clients continue to submit bounded watch-interval signals with `p_completed: false` for the existing watch-tracking path. This preserves ordinary watch-duration collection while withholding completion events.

## Why completion is temporarily withheld

The live database implementation has not yet been replaced with a server-authoritative completion protocol. The currently deployed RPC contract accepts client-provided completion state, and the completion RPC can insert a completion record based on an authenticated request without independently proving elapsed playback.

A browser-side threshold is not trustworthy: callers can invoke the RPC directly or forge playback state. Removing the normal UI call sites is containment only; it does **not** make the RPC secure against a modified client.

## Required server-side follow-up

After migration history is reconciled and a reviewed forward-only migration can safely be applied:

1. Make accepted watch time derive from server-observed signal intervals, not a client-supplied duration delta.
2. Bound each accepted interval and enforce minimum signal cadence, replay limits, and per-user/per-post rate limits.
3. Read media duration from the canonical post/media row; never trust a client-supplied duration.
4. Derive completion eligibility from accumulated server-accepted watch time and an explicit threshold.
5. Make completion insertion idempotent and reachable only through the validated server path.
6. Revoke direct execution of legacy completion functions from `authenticated`, `anon`, and `PUBLIC`; verify effective privileges and function ownership.
7. Test forged completion attempts, replayed signals, rapid repeated calls, short/long media, seeks, background tabs, network retries, and duplicate events.

Do not deploy an Edge Function as a substitute while the old public RPC remains callable.

## Database safety status

The Supabase main branch is still reported as `MIGRATIONS_FAILED`. No production DDL, DML, function, grant, policy, or migration-history changes were made as part of this client-side containment. Do not run `db push`, `migration repair`, or apply a new migration until the canonical applied-ledger candidate and recovery procedure have been independently reviewed.

## Outcome

This change stops the shipped NEXORA UI from generating unverified completion events. Server-side enforcement, anti-manipulation protections, and safe production rollout remain outstanding.
