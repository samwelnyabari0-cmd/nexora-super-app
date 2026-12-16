# Broadcast Channel Routing Repair Implementation Plan

> **For agentic workers:** Use the host's available task-by-task implementation workflow. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make every supported Nexora broadcast-channel entry point open and remain on the correct channel detail screen in the installed app and production build.

**Architecture:** Keep the existing TanStack Start file-route architecture and Supabase channel model. Regenerate the route tree from the configured Vite/TanStack plugin, then make the smallest verified correction to channel navigation or the app shell based on a regression test. Preserve the existing service-worker offline policy unless a reproducible online navigation failure is traced to it.

**Tech Stack:** React 19, TanStack Router/Start, Vite 8, Vitest 4, Supabase JS, Vercel/Nitro, service worker.

## Global Constraints

- Keep existing channel data, membership, posts, reactions, polls, owner settings, invite behavior, and access controls intact.
- Make the Broadcast Channels list, Manage action, profile channel pill, and other channel entry points resolve consistently to the channel detail screen.
- Ensure direct navigation and in-app navigation work in the installed/mobile app context.
- Prevent stale route metadata, app-shell behavior, or service-worker behavior from silently returning the user to the list.
- Do not change channel schema, RLS policies, or channel feature behavior unless a concrete routing dependency is proven to require it.
- Regenerate route metadata using the repository's configured TanStack tooling rather than hand-editing generated output.
- Do not report the issue fixed until a production build is verified and the channel detail route is observed loading by channel ID.

---

### Task 1: Reproduce the route failure and establish route-tree regression coverage

**Files:**
- Inspect: `src/routes/channels.tsx`
- Inspect: `src/routes/channels.$channelId.tsx`
- Inspect: `src/router.tsx`
- Inspect: `src/routeTree.gen.ts`
- Test: `src/routes/channels.routing.test.tsx` (proposed)

**Interfaces:**
- Consumes: `Route` from `src/routes/channels.tsx`; `Route` from `src/routes/channels.$channelId.tsx`; generated `routeTree` from `src/routeTree.gen.ts`; `getRouter()` from `src/router.tsx`.
- Produces: regression coverage proving that `/channels` and `/channels/:channelId` are registered and that the detail route resolves the dynamic `channelId` parameter.

- [ ] **Step 1: Add focused failing route tests**

Add Vitest tests that instantiate the real generated route tree with an in-memory history. Assert that:
1. `/channels` resolves to the channels list route.
2. `/channels/test-channel-id` resolves to `/channels/$channelId`.
3. The resolved detail route exposes `channelId === "test-channel-id"`.
4. The detail route is not converted to `/channels` during router loading.
5. Both route IDs appear in generated route metadata, including the `fullPaths`, `to`, and `id` type unions (enforce the type-union assertions with compile-time assignments rather than a brittle source-text check).

Use the repository's jsdom Vitest setup and mock only browser/Supabase dependencies that the route component actually needs; do not mock the router or replace the generated route tree.

- [ ] **Step 2: Verify the regression test fails on the current generated output**

Run: `bun run test -- src/routes/channels.routing.test.tsx`

Expected: the test exposes the current route-tree inconsistency or route-resolution failure before implementation. If the runtime route resolves but only the generated type unions fail, record that distinction explicitly; a type-only discrepancy must not be declared the proven runtime cause.

- [ ] **Step 3: Regenerate route metadata through the configured toolchain**

Use the existing `@lovable.dev/vite-tanstack-config` integration in `vite.config.ts`; do not manually edit `src/routeTree.gen.ts`. Run the repository build/generation path and inspect the regenerated file. Confirm the generated `FileRoutesByFullPath`, `FileRoutesByTo`, `FileRoutesById`, `FileRouteTypes.fullPaths`, `FileRouteTypes.to`, `FileRouteTypes.id`, and `rootRouteChildren` all consistently include `/channels` and `/channels/$channelId`.

- [ ] **Step 4: Verify the focused route tests pass**

Run: `bun run test -- src/routes/channels.routing.test.tsx`

Expected: both static and dynamic channel routes resolve from the generated route tree, the dynamic parameter is preserved, and no redirect to the list occurs.

- [ ] **Step 5: Run the route-related integration checks**

Run: `bun run build`

Expected: TanStack route generation and the production Vite/Nitro build complete successfully, with no route type or manifest errors.

- [ ] **Step 6: Commit the passing deliverable**

```bash
git add src/routes/channels.routing.test.tsx src/routeTree.gen.ts
git commit -m "test: cover broadcast channel route registration"
```

---

### Task 2: Correct channel entry-point navigation and app-shell interactions

**Files:**
- Modify: `src/routes/channels.tsx`
- Modify if required by the reproduced failure: `src/components/nexora/ProfileChannelPill.tsx`
- Modify if required by the reproduced failure: `src/components/nexora/AppShell.tsx`
- Inspect: `src/routes/__root.tsx`
- Test: `src/routes/channels.navigation.test.tsx` (proposed)

**Interfaces:**
- Consumes: TanStack `Link` and `useNavigate`; dynamic route destination `/channels/$channelId` with `params: { channelId: string }`; `ProfileChannelPill({ profileId }: { profileId: string })`.
- Produces: one consistent, parameter-safe navigation path for Manage, channel cards, profile Manage/Joined action, and post-creation navigation.

- [ ] **Step 1: Add focused navigation regression tests**

Cover:
1. Tapping Manage navigates to the matching channel ID.
2. Tapping a channel card navigates to that card's ID.
3. The profile channel pill's Manage/Joined action opens the same detail destination.
4. Creating a channel still navigates to the newly created channel ID.
5. Back navigation from detail returns to the list.
6. A route change to a channel detail page does not trigger an app-shell navigation reset.

Assert the destination route and parameter, not merely that a click handler ran.

- [ ] **Step 2: Verify the focused navigation tests fail before the correction**

Run: `bun run test -- src/routes/channels.navigation.test.tsx`

Expected: at least one assertion reproduces the current failure path or demonstrates that the entry points use incompatible navigation behavior. If a test cannot reproduce the production-only issue in jsdom, retain it as unit coverage and use the production build/runtime checks in Task 3 as the decisive verification.

- [ ] **Step 3: Implement the smallest evidence-based correction**

Inspect the current `reloadDocument` links in `src/routes/channels.tsx` and the `window.location.assign` call in `ProfileChannelPill.tsx`. Prefer TanStack Router's typed `Link`/navigation for internal app routes if the regression proves full document navigation is causing the failure. Use the same dynamic destination and `channelId` parameter for all channel entry points.

Inspect `AppShell` route-dependent effects and `__root.tsx`'s `Outlet`/error boundary only for a state change or redirect that demonstrably fires on channel navigation. Do not restructure the shell or remove global providers. Preserve the existing create-channel flow and the delete-channel return-to-list action.

- [ ] **Step 4: Verify focused navigation tests pass**

Run: `bun run test -- src/routes/channels.navigation.test.tsx`

Expected: all tested entry points resolve to the intended dynamic channel route; creation and back-navigation behavior remain correct.

- [ ] **Step 5: Run affected integration checks**

Run: `bun run test -- src/routes/channels.routing.test.tsx src/routes/channels.navigation.test.tsx`

Expected: route registration and all entry-point navigation tests pass together.

- [ ] **Step 6: Commit the passing deliverable**

```bash
git add src/routes/channels.tsx src/components/nexora/ProfileChannelPill.tsx src/components/nexora/AppShell.tsx src/routes/channels.navigation.test.tsx
git commit -m "fix: keep broadcast channel navigation on detail route"
```

Only stage files actually changed; omit inspected-only files and any unmodified conditional paths from the command.

---

### Task 3: Verify detail-page mounting, service-worker behavior, and production delivery

**Files:**
- Inspect/modify only if reproduced: `public/sw.js`
- Inspect: `src/routes/channels.$channelId.tsx`
- Inspect: `src/components/nexora/AppShell.tsx`
- Test: `src/routes/channels.detail-loading.test.tsx` (proposed)
- Build output: `.vercel/output` (generated; do not commit)

**Interfaces:**
- Consumes: `ChannelPage`'s `Route.useParams()`, its `load()` query on `channels.id`, `loadMessages()`, and the service worker's `fetch` navigation handler.
- Produces: verified behavior that a requested channel ID reaches the detail component, its channel-by-ID query runs, and the app remains on the detail page after loading.

- [ ] **Step 1: Add focused detail-loading and service-worker regression tests**

Test that:
1. A valid channel ID causes a `channels.select(...).eq("id", channelId)` query.
2. A successful channel result renders the channel name and owner settings for the owner.
3. A missing/inaccessible channel shows the existing unavailable state and does not silently navigate to the list.
4. A failed online deep-link fetch does not substitute the cached home document for a channel URL.
5. A successful navigation request for a channel URL is returned unchanged by the service-worker navigation handler.

Mock Supabase at the query boundary and the service-worker `fetch`/Cache APIs; preserve the real detail-route parameter plumbing.

- [ ] **Step 2: Verify the focused tests against the current implementation**

Run: `bun run test -- src/routes/channels.detail-loading.test.tsx`

Expected: the detail loader tests establish whether the page mounts and queries by ID; the service-worker tests establish whether its existing offline-only fallback can affect the observed online case.

- [ ] **Step 3: Make only a reproduced correction**

If the detail route mounts but its loader fails, correct the route parameter or loader lifecycle without changing channel authorization or schema. If the service worker is proven to intercept a successful online navigation incorrectly, correct only the navigation handler and retain the rule that a failed deep link must never fall back to the cached home document. If neither is implicated, leave both files unchanged.

- [ ] **Step 4: Verify detail-loading and service-worker tests pass**

Run: `bun run test -- src/routes/channels.detail-loading.test.tsx`

Expected: valid detail routes query the requested ID, render the existing owner/member interface, and do not redirect; offline fallback remains limited to its explicitly intended behavior.

- [ ] **Step 5: Run full verification**

Run: `bun run test`

Expected: all Vitest tests pass.

Run: `bun run lint`

Expected: ESLint completes without errors attributable to this change.

Run: `bun run build`

Expected: the production Vite/Nitro build succeeds and includes both channel routes.

After deployment, inspect the Vercel production deployment state and runtime/Supabase logs. A successful verification requires the channel detail screen to stay open and a channel-by-ID request to appear for the tapped channel. Confirm Manage, the channel card, profile channel pill, settings, posts, and return-to-list behavior.

- [ ] **Step 6: Commit the passing deliverable**

```bash
git add public/sw.js src/routes/channels.$channelId.tsx src/routes/channels.detail-loading.test.tsx
git commit -m "test: verify broadcast channel detail loading"
```

Only stage the service worker or detail route if it was actually changed; otherwise commit the new focused test file alone.

---

## Unresolved externally observable decisions

- **Production rollout:** the implementation will use the existing GitHub-to-Vercel production deployment path after all tests and build checks pass. If the Vercel deployment fails, keep the last known-good production deployment active and report the failure rather than claiming the fix is live.
- **Offline channel access:** channel detail content remains network-backed as it is today; this repair will not introduce offline caching of private channel data.
- **Unauthenticated channel entry:** preserve current public/private access behavior and existing sign-in/join prompts; do not add a new redirect policy as part of the routing repair.
