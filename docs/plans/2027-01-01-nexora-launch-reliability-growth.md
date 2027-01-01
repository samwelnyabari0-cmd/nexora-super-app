# NEXORA Launch Reliability and Growth Programme Implementation Plan

> **For agentic workers:** Use the host's available task-by-task implementation workflow. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the existing NEXORA application into a dependable, fast, offline-resilient creator and commerce platform with verified security, monetisation, and Google Play release gates.

**Architecture:** Preserve the current TanStack Start, React, Supabase, IndexedDB, service-worker, Vercel and GitHub Actions architecture. Improve shared foundations first, then integrate platform compliance, Android packaging and revenue paths without activating unverified database or payment capabilities. Treat network-backed operations as asynchronous while rendering cached content immediately and refreshing in the background.

**Tech Stack:** TypeScript, React 19, TanStack Start/Router, Supabase JS, IndexedDB, Vitest, ESLint, Vite/Nitro, GitHub Actions, Vercel; Android packaging/billing technology to be selected after a repository and Play policy compatibility spike.

## Global Constraints

- Preserve existing working features, accounts, user content, media, memberships, orders and payment records.
- Keep the mobile dock fixed in this order: Home, Explore, Reels, Create, Videos, Messages, Profile; do not show it on auth or full-screen editor routes.
- Maintain NEXORA dark Aurora Glass styling and mobile-first 100dvh layouts.
- Hydrate cached feeds and projects before network refresh where safe; do not claim network operations can have no loading state.
- Scope private offline data to its owner and never replay queued mutations under a different account.
- Use server-side entitlement and payment verification; never trust client-supplied prices or tier claims.
- Do not apply unverified Supabase migrations, bulk-revoke SECURITY DEFINER grants, enable marketplace payouts, or run live money transfers.
- Keep AI video generation visibly Coming Soon until the owner authorises a funded provider.
- Do not claim end-to-end encryption without a reviewed key-exchange and session-encryption implementation.
- Verify tests, lint, production build, GitHub Actions and Vercel deployment before reporting each release gate.

---

### Task 1: Restore the persistent mobile navigation contract

**Files:**
- Modify: `src/components/nexora/AppShell.tsx`
- Test: `src/components/nexora/AppShell.navigation.test.ts`

**Interfaces:**
- Consumes: `mobileNav`, `shouldRenderMobileDock(isAuthRoute, keyboardOpen, path)`.
- Produces: keyboard-independent dock visibility for ordinary application routes; editor and auth route exclusions remain unchanged.

- [ ] **Step 1: Add focused regression assertions**

Assert that the dock remains visible when the keyboard is open on Home, Explore, Reels, Videos, Messages and Profile; remains hidden on auth routes; and remains hidden on `/create`, `/chrono`, `/edits`, `/editor`, `/new-post` and `/cutstudio`.

- [ ] **Step 2: Verify the relevant failure**

Run: `npm test -- src/components/nexora/AppShell.navigation.test.ts`

Expected: the keyboard-open visibility assertion fails against the current implementation.

- [ ] **Step 3: Implement the minimum behavior**

Change `shouldRenderMobileDock` to exclude only auth and full-screen editor routes. Preserve the existing seven-item order and fixed positioning. Keep keyboard-aware main-content padding and safe-area spacing so the dock does not overlap the active input.

- [ ] **Step 4: Verify the focused pass**

Run: `npm test -- src/components/nexora/AppShell.navigation.test.ts`

Expected: all navigation assertions pass.

- [ ] **Step 5: Run the affected integration check**

Run: `npm test -- src/components/nexora/AppShell.navigation.test.ts src/components/nexora/NexoraVideoPlayer.test.tsx`

Expected: the dock contract and nearby app-shell/media tests pass.

- [ ] **Step 6: Commit the passing deliverable**

```bash
git add src/components/nexora/AppShell.tsx src/components/nexora/AppShell.navigation.test.ts
git commit -m "fix(navigation): keep mobile dock visible with keyboard"
```

### Task 2: Make CI a meaningful whole-repository quality gate

**Files:**
- Modify: `.github/workflows/ci.yml`
- Inspect and correct only evidenced failures in files surfaced by the full lint/type check.
- Test: existing Vitest suite and GitHub Actions workflow.

**Interfaces:**
- Consumes: package scripts `npm test`, `npm run lint`, `npm run build`.
- Produces: one CI workflow that runs the complete test suite, repository ESLint and production build on pushes and pull requests.

- [ ] **Step 1: Establish baseline**

Run: `npm test`, `npm run lint`, `npm run build` in the repository CI environment and retain complete logs.

- [ ] **Step 2: Add only reproducible regression tests**

For every failure fixed, add a focused Vitest test where behavior can be expressed as a unit/integration test. Do not suppress lint rules globally or exclude broad directories to manufacture a green run.

- [ ] **Step 3: Enforce complete checks**

Update `.github/workflows/ci.yml` so CI runs `npm test`, `npm run lint`, and `npm run build`. Keep the existing Node version, dependency installation strategy and concurrency controls unless evidence requires a change.

- [ ] **Step 4: Verify**

Expected: all three commands exit zero in the GitHub Actions run; report any baseline failure that cannot safely be fixed instead of weakening the gate.

### Task 3: Improve feed retrieval and media-start performance without schema changes

**Files:**
- Modify: `src/components/nexora/StrictMediaFeed.tsx`
- Modify: `src/components/nexora/StrictMediaFeed.test.ts`
- Inspect: `src/components/nexora/NexoraMediaThumbnail.tsx`, `src/components/nexora/NexoraVideoPlayer.tsx`, `src/lib/feed-video-playback.ts`
- Test: focused feed, thumbnail and playback tests.

**Interfaces:**
- Consumes: existing `get_balanced_nexora_feed` RPC, public `user_media_posts` fallback, offline snapshot APIs and media resolver.
- Produces: bounded feed requests, stable cursor/page state where the existing RPC contract supports it, immediate cached hydration, bounded poster resolution, and one-active-video playback.

- [ ] **Step 1: Map current RPC and schema contracts**

Inspect the RPC definition and migrations already present in the repository. Confirm whether it supports cursor pagination or only offset/limit. Do not alter the database schema or deploy migrations as part of this task.

- [ ] **Step 2: Add tests for bounded candidate retrieval and pagination edges**

Cover empty pages, duplicate IDs across page boundaries, deleted/hidden records, stable ordering, offline snapshot fallback, and stale media URL refresh.

- [ ] **Step 3: Implement using supported interfaces**

Remove the 500-row over-fetch. Request only a bounded page from the existing RPC. If cursor pagination is not supported, use the safest bounded page strategy available and document the remaining RPC limitation rather than inventing arguments. Preserve profile chronological ordering and accepted-collaborator merging. Keep thumbnail resolution batched and full media resolution lazy.

- [ ] **Step 4: Verify focused tests**

Run: `npm test -- src/components/nexora/StrictMediaFeed.test.ts src/components/nexora/NexoraVideoPlayer.test.tsx src/lib/feed-video-playback.test.ts`

Expected: all focused feed and playback tests pass, including no duplicate media items and no more than one automatically active video.

- [ ] **Step 5: Verify integration**

Run: `npm test` and `npm run build`.

Expected: all existing tests pass and production build succeeds.

### Task 4: Harden offline persistence and replay boundaries

**Files:**
- Modify only if tests demonstrate a defect: `src/lib/offline-storage.ts`, `src/lib/offline-action-sync.ts`, `src/lib/offline-social-sync.ts`
- Test: `src/lib/offline-storage.test.ts` and focused offline sync tests.

**Interfaces:**
- Consumes: IndexedDB database `nexora-offline-db`, owner-scoped snapshots, action outbox, retry-delay and attachment-validation helpers.
- Produces: deterministic owner isolation, safe retry/defer/conflict handling, deduplicated replay where server idempotency keys already exist, and storage-persistence request on supported browsers.

- [ ] **Step 1: Add regression tests**

Cover account switching with pending outbox items, repeated sync attempts, permanent 4xx versus transient 429/5xx, offline transitions during replay, unavailable IndexedDB, quota failures, and preservation of attachment blobs.

- [ ] **Step 2: Verify failures**

Run the focused Vitest suites and record which assertions expose current behavior.

- [ ] **Step 3: Implement bounded fixes**

Never replay another account's actions; never delete an outbox item before a confirmed server mutation; never retry permanent authorization/validation errors; use existing idempotency contracts and do not add speculative database fields.

- [ ] **Step 4: Verify**

Run focused offline tests, then `npm test` and `npm run build`.

### Task 5: Launch compliance, Android and monetisation readiness gates

**Files:**
- Inspect: `src/lib/subscription.functions.ts`, `src/lib/paystack.functions.ts`, `supabase/functions/delete-account/index.ts`, `docs/audits/*`, `docs/legal/*`, `package.json`, PWA manifest and route tree.
- Proposed additions after compatibility review: external account-deletion request route, Play Store policy and Data Safety evidence, Android packaging project, billing adapter and release runbook.

**Interfaces:**
- Consumes: authenticated server functions, existing subscription rows/RPCs, Paystack verification, account deletion endpoint and existing legal/moderation routes.
- Produces: documented release checklist, verified digital/physical payment separation, account deletion web resource, server-authoritative entitlements and Android internal-test build.

- [ ] **Step 1: Reconcile security evidence**

Review each SECURITY DEFINER function and RLS policy individually, current migration history, deletion semantics, moderation/report/block flows and webhook delivery. Do not mass-revoke grants or change production database state without authoritative evidence.

- [ ] **Step 2: Add policy-focused tests and documentation**

Test account ownership, payment reference/user/amount/currency matching, subscription expiry, replay protection, refund state and deletion idempotency. Document Data Safety disclosures from actual SDK/data behavior.

- [ ] **Step 3: Select Android integration**

Compare Capacitor/native shell options against the current web app, supported Android API target, deep links, media playback, notification behavior, offline storage and Play Billing. Select only after a build spike demonstrates the actual project structure and plugin compatibility.

- [ ] **Step 4: Implement only verified release paths**

Use Play Billing for Android digital subscriptions/features where required; keep physical merchant purchases on eligible payment rails. Keep payouts and marketplace settlement disabled until migration, KYC, webhook, escrow, refund and sandbox evidence all pass.

- [ ] **Step 5: Verify release readiness**

Expected: clean automated checks, reproducible Android internal-test build, tested account deletion, accurate Data Safety and privacy materials, verified test purchases and entitlement expiry, and documented human-device test evidence.

## Unresolved product decisions

- Android delivery format: Capacitor native application versus another wrapper; decide after the Android build spike, not by assumption.
- Play Billing product catalogue and final price localisation: confirm the actual product IDs, regions and displayed prices before creating production products.
- Native calls and true end-to-end encrypted messaging: scope only after choosing a reviewed protocol and key-recovery/device-linking model; do not label existing chat lock as E2EE.
- Launch-market scope and minimum age: determine before finalising child-safety policy and onboarding restrictions.
- The USD 1,000 first-month target is a business objective, not a guaranteed outcome; revenue reporting must distinguish gross sales, platform fees, processing fees, refunds, tax and net proceeds.
