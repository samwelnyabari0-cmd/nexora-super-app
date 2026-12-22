# NEXORA Spatial Carousel — Stage 02 Lens Canvas

Date: 2026-12-22
Status: Approved implementation constraints

## Goal
Make a mixed-media carousel a first-class creation experience as soon as a user selects multiple photos and/or videos/Reels, while retaining the spatial deck editor and existing publishing pipeline. Multi-video decks expose the advanced video editor on each active video slide. Do not replace the existing 100dvh Creator Forge shell, stage navigation, fixed action dock, or publishing pipeline.

## Non-negotiable bottom dock contract
The existing bottom fixed action dock in `CreatorStudioMobileFlow.tsx` is already working and must be preserved exactly. Do not redesign, move, resize, restyle, replace, or add a second fixed dock.
- Preserve the existing `<footer data-testid="creator-forge-action-dock">` and its `.nx-dock-meta` / `.nx-dock-actions` structure.
- Preserve the existing stage-dependent actions and labels: Launch = **Continue to edit**; Lens = **Review post**; Publish = **Save draft** and **Publish post**.
- Preserve the existing `goNext`, `goBack`, `props.onSaveDraft`, and `props.onPublish` handlers and disabled conditions. In particular, the Launch button remains disabled until at least one media item is selected.
- Preserve its fixed placement, safe-area behavior, z-index, dimensions, and current CSS. Do not add a new flow bar, footer, or navigation row.
- Carousel controls belong inside the Lens content region only. The Lens content must scroll within its existing available area and must reserve enough bottom padding so the existing dock never overlaps interactive content.
- Add a regression test that asserts the existing dock remains present, the Continue to edit label and click transition remain functional, and carousel controls do not render inside the footer.

## Current architecture
- `src/routes/create.tsx` owns selected media blobs, cover index, per-slide framing, focal points, zoom, draft persistence, and upload/publish handlers.
- `CreatorMediaCarouselEditor.tsx` renders real selected media, thumbnails, cover selection, per-slide framing/position/zoom, replacement, reordering, duplication, and removal. Multi-item decks are surfaced inside Media intake immediately after selection; mixed image/video selections are allowed regardless of the initial Post/Reel format.
- When a multi-item deck's active slide is a video, the existing `AdvancedVideoStudioEditor` is available for that slide. Export replaces only that slide and revalidates the full deck through the existing `pickMedia` validation path.
- `CreatorStudioMobileFlow.tsx` owns the Launch → Lens → Publish mobile flow and supplies the editor as `advancedEditor`.
- Draft persistence currently serializes cover index, frame ratios, focal points, and zooms through `media_composition` plus local draft cache.

## Design
1. Keep the existing shell and real media blobs. Render the mixed-media deck inside the scrollable Media intake area immediately after multiple files are selected, before the creator presses Continue to edit. Keep the deck available in the Lens editing flow as well. The existing footer dock is immutable.
2. Make the carousel a spatial deck: allow mixed image/video slides, swipe/scroll-snap between full-size slide frames, synchronize active slide and thumbnail selection, and keep the cover indicator attached to the selected cover. The mobile multi-select input must accept both `image/*` and `video/*` even when the selected top-level format is Reel or Video. If a creator opens the picker again while media is already selected, append the new items instead of replacing the deck.
3. For a deck with more than one item, expose the existing advanced video studio on every active video slide (including a single video mixed with photos). Export must replace only the active video, preserve all other slides and order, and pass the full updated file list through `pickMedia` so current upload-size/type validation still applies. The advanced editor adds playback-speed and horizontal-mirror controls that are applied to the rendered export.
4. Add per-slide hotspot authoring with normalized 0–100 coordinates and a compact reticle overlay. Free permits one hotspot per deck; Pro permits five; Studio has no configured cap. Hotspots remain editor metadata until a viewer-side renderer and persistence contract are explicitly available.
5. Add tier-gated advanced controls. Free: up to six slides, cover lock, framing and one hotspot. Pro: up to 15 slides, reorder/swap, per-slide filters/hotspots and swipe analytics entry points. Studio: seam-bridge and A/B branch authoring, collaborator slide locks, provenance-signing entry points.
6. Do not fake analytics, provenance signatures, collaborator locks, or remote branching. Where backend/viewer support is absent, show a clearly labelled preview/locked state and keep metadata local to the draft until a versioned persistence shape is implemented.
7. Extend the existing draft `media_composition` payload compatibly (versioned optional metadata); preserve reads of version 1 drafts and existing publish handlers. Do not change media upload or feed publishing semantics.
8. Preserve accessibility: keyboard-operable controls, labelled slide navigation, visible focus, reduced-motion-aware scrolling, and non-color-only active states.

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
- Regression tests prove the existing bottom dock and Continue to edit behavior are unchanged.
- Existing Creator Forge tests remain green.
- Run targeted tests, lint on changed files, and production build before opening a PR.
- After merge, verify GitHub CI and Vercel production deployment state. Do not claim end-to-end publish or viewer analytics without an authenticated publish/viewer test.
