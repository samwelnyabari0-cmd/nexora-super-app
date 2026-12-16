# Broadcast Channel Routing Repair Design

## Problem
In the Nexora app, tapping Manage or the user's channel card attempts navigation but returns to the Broadcast Channels list. Production logs show successful list/channel-list requests but no channel-detail data request after the interaction. The channel record exists, so the failure appears to occur before the detail component's data loader executes.

## Goals
- Keep existing channel data, membership, posts, reactions, polls, settings, and invite behavior intact.
- Make the Broadcast Channels list, Manage action, profile channel pill, and other channel entry points resolve consistently to the channel detail screen.
- Ensure direct navigation and in-app navigation work in the installed/mobile app context.
- Prevent stale route metadata, app-shell behavior, or service-worker behavior from silently returning the user to the list.

## Scope
Inspect and repair TanStack file-route definitions and generated route metadata; route build/generation configuration and production route manifest; all channel navigation links and imperative navigation calls; root route, app shell, auth/session guards, and navigation side effects; and service-worker navigation handling/cache behavior affecting channel deep links.

Do not change channel schema, RLS policies, or channel feature behavior unless a concrete routing dependency is proven to require it.

## Preferred approach
Regenerate route metadata using the repository's configured TanStack tooling rather than hand-editing generated output. Normalize channel entry points to use supported router navigation consistently. If the installed app's navigation lifecycle is the cause, make the smallest targeted correction there. Preserve a real server document-navigation fallback only if verified to be supported and necessary.

## Verification
- Run repository build and type checks.
- Confirm /channels and /channels/{channelId} exist in generated route metadata and production output.
- Confirm Manage and the channel card resolve to the same detail route.
- Confirm detail-page mounting triggers the Supabase channel-by-ID query.
- Confirm the owner sees channel settings and composer, and existing members see updates/posts.
- Confirm browser back navigation returns to /channels without a redirect loop.
- Inspect production deployment status and runtime logs after deployment.

## Rollout
Use a dedicated branch and pull request. Merge and deploy only after build checks pass. Verify the production deployment before reporting completion.