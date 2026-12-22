# NEXORA Spatial Carousel — Stage 02 Lens Canvas

Date: 2026-12-22
Status: Proposed implementation design

## Goal
Upgrade the existing Creator Forge Stage 02 carousel editor into a spatial deck of real uploaded media, without replacing the existing 100dvh Creator Forge shell, stage navigation, fixed action dock, or publishing pipeline.

## Current architecture
- `src/routes/create.tsx` owns selected media blobs, cover index, per-slide framing, focal points, zoom, draft persistence, and upload/publish handlers.
- `CreatorMediaCarouselEditor.tsx` renders real selected media, thumbnails, cover selection, per-slide framing/position/zoom, replacement, reordering, duplication, and removal.
- `CreatorStudioMobileFlow.tsx` owns the Launch → Lens → Publish mobile flow and supplies the editor as `advancedEditor`.
- Draft persistence currently serializes cover index, frame ratios, focal points, and zooms through `media_composition` plus local draft cache.

## Design
1. Keep the existing shell and real media blobs. The Lens stage remains bounded by the current mobile viewport and its scroll container; the editor must not add a second fixed dock or global navigation.
2. Make the carousel a spatial deck: swipe/scroll-snap between full-size slide frames, synchronize active slide and thumbnail selection, and keep the cover indicator attached to slide zero/selected cover.
3. Add per-slide hotspot authoring with normalized 0–100 coordinates and a compact reticle overlay. Free permits one hotspot per deck; Pro permits five; Studio has no configured cap. Hotspots remain editor metadata until a viewer-side renderer and persistence contract are explicitly available.
4. Add tier-gated advanced controls. Free: up to six slides, cover lock, framing and one hotspot. Pro: up to 15 slides, reorder/swap, per-slide filters/hotspots and swipe analytics entry points. Studio: seam-bridge and A/B branch authoring, collaborator slide locks, provenance-signing entry points.
5. Do not fake analytics, provenance signatures, collaborator locks, or remote branching. Where backend/viewer support is absent, show a clearly labelled preview/locked state and keep metadata local to the draft until a versioned persistence shape is implemented.
6. Extend the existing draft `media_composition` payload compatibly (versioned optional metadata); preserve reads of version 1 drafts and existing publish handlers. Do not change media upload or feed publishing semantics.
7. Preserve accessibility: keyboard-operable controls, labelled slide navigation, visible focus, reduced-motion-aware scrolling, and non-color-only active states.

## Data flow
Selected File/Blob[] remains the source of truth in `create.tsx`. The editor receives the current files and per-slide arrays through props and emits changes through existing callbacks. New hotspot/branch/bridge metadata is lifted to `create.tsx` so autosave, explicit draft save, and draft restoration can round-trip it. Publish continues to consume the existing media files and selected cover; unsupported advanced metadata must not block publishing.

## Failure and limits
- Enforce plan limits in event handlers as well as UI affordances.
- Never silently drop slides when changing plan; block additions beyond the active plan and explain the limit.
- Clamp active index and cover index after remove/reorder.
- Revoke object URLs when source blobs change or the editor unmounts.
- If advanced metadata cannot be restored from older drafts, default safely to an empty metadata set.

## Verification
- Unit tests for swipe/thumbnail synchronization, cover index preservation on reorder/remove, plan caps, hotspot caps/coordinates, and draft metadata round-trip.
- Existing Creator Forge tests remain green.
- Run targeted tests, lint on changed files, and production build before opening a PR.
- After merge, verify GitHub CI and Vercel production deployment state. Do not claim end-to-end publish or viewer analytics without an authenticated publish/viewer test.
