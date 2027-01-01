# News thumbnail-cache performance verification

**Review date:** 2027-01-01  
**Endpoint:** Supabase REST `/rest/v1/football_announcements` called by the `football-content-sync` Edge Function  
**Implementation:** `df7a9b47bb5a461d183c0f2d493aca399f81961d`  
**Deployed Edge Function:** `football-content-sync`, version 57, active  
**Production database writes:** No schema changes; the function performs its existing sync operations.

## Change

The synchroniser previously loaded up to 500 thumbnail-cache rows for every publisher, then used only the current feed's story IDs (up to 20 per publisher). The new implementation builds a deduplicated publisher-ID filter from the current feed response, skips cache reads for empty feeds, and retrieves only matching cache entries.

## Before-and-after measurement

The following read-only Supabase Edge log queries measured database-origin time for requests from the Deno Edge Function user agent.

| Measurement | Before | After |
|---|---:|---:|
| Window (UTC) | 11:30–12:20 | 12:25–13:15 |
| Requests | 121 | 59 |
| p95 database-origin time | 5,547 ms | 843.7 ms |
| Maximum database-origin time | 5,625 ms | 1,128 ms |
| Requests at or above 1,000 ms | 84 | 1 |

The p95 database-origin time decreased by approximately **84.8%** (about 4.70 seconds). Requests at or above one second fell from 84 to 1.

The Edge Function version 57 was active at approximately 12:23:19 UTC, between the two measurement windows.

## Interpretation and limits

- This is a real production observation for one background endpoint, not a synthetic benchmark.
- It measures database-origin time, not total app screen latency, video startup time or user-perceived feed speed.
- The two windows had different request volumes (121 versus 59); the result is encouraging but not a controlled randomized experiment.
- Continue monitoring additional sync cycles to establish whether the improvement is sustained.
- Do not extrapolate this percentage to Home, Reels, Watch, messaging, or the whole application.

## Verification

- The dedicated thumbnail-cache query regression tests passed.
- Main CI passed the full test suite, affected lint checks and production build on commit `1804e32a94cd769c48106727308dffc7f9664e59`.
- Vercel production deployment for that commit reached `READY`.
- No database migration, grant, RLS or payment change was made for this optimization.
