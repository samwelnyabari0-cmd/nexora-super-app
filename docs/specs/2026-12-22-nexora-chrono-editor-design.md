# NEXORA Chrono Editor — Product and Technical Design

Date: 2026-12-22
Status: Design approved by user; specification submitted for review
Repository: samwelnyabari0-cmd/nexora-super-app

## 1. Product goal

Build NEXORA Chrono Editor as a dedicated, internal editing workspace inside the existing NEXORA Super-App. It is a professional mixed-media editor for photos and videos, with a shared multi-track timeline and separate tools appropriate to each media type.

Chrono is not a separate application and must not replace Creator Studio or the existing Create/Edit flow. It reuses NEXORA authentication, Vault/media access, existing upload/storage infrastructure, and Creator Studio publishing.

The visual requirement is explicit: the workspace should closely follow the professional dark editing interfaces shown in the user's reference images. Do not simplify it into a generic mobile form or a single-column list editor.

## 2. Visual direction and responsive composition

### 2.1 Reference-image fidelity

Use the reference images as the design target for the overall visual language and composition:

- Professional dark/near-black editing environment with restrained contrast, clear panel boundaries, compact labels, and precise controls.
- A media browser/bin with thumbnail previews.
- A large, prominent preview monitor/canvas.
- A multi-track timeline with clip thumbnails, distinct audio lanes/waveforms, a visible playhead/ruler, and editing controls.
- Contextual inspector/tool panels for selected media, image adjustments, video properties, audio and effects.
- Dense but legible desktop/tablet information hierarchy, with controls grouped by task.
- Avoid oversized cards, excessive empty space, decorative gradients that compete with the preview, and overlapping controls.
- Preserve the same information architecture at phone sizes; adapt placement rather than removing important capabilities.

The reference images are visual guidance, not a request to copy another product's branding, icons, or proprietary assets. Use NEXORA typography, iconography and design tokens while matching the reference composition.

### 2.2 Tablet and landscape workspace

Use the full professional arrangement:

1. Top project bar: Chrono identity, project title/status, undo, redo, save/sync state, export.
2. Left media browser: Vault/project media, import/add media, thumbnails and media categories.
3. Center preview monitor: active composition, transport controls, timecode and aspect-ratio-aware canvas.
4. Right contextual inspector: tools and editable properties for the selected clip/layer.
5. Bottom timeline: multiple video/photo/overlay/audio tracks, clip thumbnails, waveforms, ruler, playhead, zoom and track controls.

Panels must be resizable/collapsible where practical and retain usable minimum widths. Timeline remains a major workspace region, not a small strip.

### 2.3 Portrait phones

Recompose the same workspace for touch:

- Top project bar remains compact and keeps save/export reachable.
- Preview remains prominent and preserves the selected composition's aspect ratio.
- Media browser becomes a collapsible drawer/sheet.
- Timeline remains visible as a compact, horizontally scrollable multi-track editor with clear track identity and touch-sized clip handles.
- Contextual inspector opens as a tool drawer or bottom panel.
- Switching between preview, timeline and inspector must not lose selection or project state.
- No horizontal page overflow, clipped primary controls, overlapping fixed docks, or hidden critical actions.

### 2.4 Landscape phones

Use a condensed professional arrangement with a wider preview and timeline. Keep media browser and inspector collapsible.

## 3. Architecture and integration

### Selected approach: dedicated internal workspace

Create a dedicated Chrono route and focused components/services. Reuse existing application shell, session/authentication, media infrastructure and navigation conventions.

Likely integration points discovered in the current repository:

- `src/routes/create.tsx` — current creator intake, media selection, draft and publish flow.
- `src/components/nexora/AdvancedVideoStudioEditor.tsx` — existing video editing capabilities to reuse or extract behind stable interfaces.
- `src/components/nexora/creator-studio/CreatorMediaCarouselEditor.tsx` — mixed-media slide editing and per-slide framing.
- `src/components/nexora/creator-studio/creatorStudioActionHost.ts` — Creator Studio action integration.
- Existing local creator-draft cache and account-scoped `creator_drafts` storage/table — inspect and extend compatibly rather than creating a parallel media system.

The implementation plan must inspect the current router, navigation, media URL lifecycle, draft schema, storage upload pipeline, and test conventions before selecting final component boundaries or database changes.

Suggested component boundaries (names are provisional and may be adjusted to repository conventions):

- ChronoWorkspace: route-level orchestration, project lifecycle and responsive layout.
- ChronoProjectBar: project title, save/sync status, undo/redo, export.
- ChronoMediaBrowser: Vault/project media selection and import.
- ChronoPreviewMonitor: active composition preview and transport.
- ChronoTimeline: tracks, clips, ruler, playhead, selection, trim and reorder.
- ChronoInspector: context-sensitive clip, image, video, audio and effect properties.
- ChronoProjectStore: versioned project state, history and serialization.
- ChronoExportService: capability-aware export, progress and output handoff.
- ChronoCreatorBridge: safe snapshot intake and edited-result return.

Keep editing state, UI panels, persistence and export responsibilities separate. Avoid placing the entire editor in one oversized component.

## 4. Project and timeline model

Support mixed photo/video projects in one shared timeline. The model must be versioned and serializable. A project contains:

- Stable project ID, owner ID, title, created/updated timestamps and schema version.
- Project canvas/aspect ratio and frame rate settings.
- Ordered tracks with stable IDs and track types (video/photo, overlay, audio).
- Clips with stable IDs, media type, source reference, aspect ratio, timeline start/duration, source trim range, filter/effect state, transform/framing and layer ordering.
- Optional text, title, caption, sticker, shape and overlay elements.
- Audio clips with source, trim, gain/volume and fade settings.
- Undo/redo history represented as bounded reversible operations or snapshots; do not persist unbounded full media blobs in history.

The incoming handoff snapshot must preserve at minimum: `id`, `type`, `src`, `aspectRatio`, `trim`, and `filter`. Add a schema version and originating slot/track information so the result can return to the correct destination.

Never treat a temporary object URL as a durable cloud source. Store durable storage paths/asset identifiers and recreate object URLs for local previews. Revoke temporary URLs when no longer used.

## 5. Creator Studio handoff and return

The Stage 01 intake action row will contain a compact **Ext Edit ↗** chip beside Cam, Vault and + Mix. It must remain on one line without wrapping or clipping.

The Stage 02 Edit & Timeline tool strip will contain a secondary Chrono launch icon at its end. It must be visually distinct from in-place Split, Crop and Opacity tools.

On launch:

1. Capture the active media/deck and selected clip.
2. Serialize a versioned snapshot, including the required clip fields and return destination (COVER or active timeline track/slot).
3. Persist the snapshot before navigation.
4. Navigate internally to Chrono; do not use the placeholder `nexora-editor://open` external scheme.
5. Chrono imports the snapshot and edits a non-destructive working copy.

On return:

1. Commit the edited result to the original COVER or active track/slot.
2. Preserve the stable clip ID and ordering unless the user explicitly changes them.
3. Refresh the preview and draft state in Creator Studio.
4. Handle browser visibility changes, route return and interrupted sessions without duplicating imports.
5. If the edited file cannot be returned or stored, retain the original and show an actionable error; never silently replace it with an empty or broken source.

Use internal route state plus durable draft/project handoff data, not localStorage-only transient data. Validate ownership and media references on every import/return boundary.

## 6. Editing capabilities by stage

### Stage 1 — Foundation

- Dedicated internal route and reference-matched responsive workspace.
- Mixed photo/video media browser and shared multi-track timeline.
- Preview monitor with playback/scrubbing for supported media.
- Add, select, reorder, duplicate and remove clips.
- Basic trim/split and clip positioning.
- Project create/open/rename/save and autosave.
- Cloud persistence tied to the signed-in NEXORA account plus device-local recovery for offline/interrupted sessions.
- Creator Studio handoff and return for active clip and COVER.
- Project schema versioning and migration-safe reads.
- Clear save/sync/error states.

### Stage 2 — Editing suite

Photo tools:
- Crop, rotate, resize, aspect ratio, zoom and positioning.
- Exposure, brightness, contrast, saturation, temperature and tint.
- Filter presets and intensity.
- Blur/background treatment where technically supported.

Video tools:
- Trim, split, speed and playback controls.
- Per-clip filters and visual adjustments.
- Audio volume and clip-level mute.
- Frame/cover selection and transformations.

Shared creative tools:
- Multiple visual/overlay tracks.
- Text, animated titles, captions/subtitles, stickers and shapes.
- Transitions and basic motion effects.
- Music, sound effects and voiceover recording.
- Audio gain, fade-in/fade-out and mixing.
- Keyboard and touch interactions with accessible labels and focus states.

### Stage 3 — Professional production

- Keyframe animation for supported transforms/effects.
- Advanced color grading and effect controls.
- More detailed audio mixing and automation.
- Export profiles and progress/retry flow.
- 720p, 1080p and 4K video output where the selected browser/device and processing pipeline support it.
- Selectable 24, 30 and 60 FPS where supported by the actual export path.
- Adjustable quality/compression settings.
- High-resolution JPG and PNG photo export.
- MP4 video export where supported by the chosen encoder pipeline.

Do not display unsupported export settings as if they work. Detect capabilities and clearly explain device/browser limits. If browser-side encoding cannot reliably provide a requested profile, use an available supported server-side processing path only after confirming its availability, cost and storage contract. Do not introduce an unapproved paid external service as a requirement.

## 7. Saving, storage and offline recovery

Use a hybrid cloud + device model:

- Cloud projects are scoped to the authenticated owner and protected by row-level security.
- Reuse existing NEXORA media upload/storage paths where possible.
- Store project metadata separately from large media blobs.
- Device-local recovery stores the minimum necessary project state and pending edits; avoid duplicating large originals unnecessarily.
- Queue safe metadata changes while offline and synchronize when connectivity returns.
- Resolve conflicts explicitly; do not silently overwrite a newer cloud version.
- Show saved, saving, offline, sync-pending and error states.
- Preserve original source media; editing is non-destructive until an exported/committed derivative is explicitly created.
- Define retention and cleanup for abandoned temporary exports and local recovery entries.

Before adding migrations, inspect the current creator draft schema and existing storage policies. Any new table/bucket/policy must be owner-scoped, tested, and backward-compatible. Do not weaken existing RLS.

## 8. Export and media correctness

- Preserve project canvas ratio and per-clip framing through preview and export.
- Avoid silently reframing or re-editing media on the Creator Studio review page.
- Use the same edit metadata for preview, exported media and returned Creator Studio media.
- Provide export progress, cancellation where safe, retry on recoverable failures and clear unsupported-format errors.
- Do not claim an export succeeded until the output blob/file has been produced and validated.
- Preserve original source assets and stable clip identifiers.

## 9. Security, privacy and performance

- Require authenticated access to private projects and private Vault assets.
- Enforce ownership in backend queries and storage policies, not only in UI.
- Validate imported media type, size and metadata.
- Do not expose private storage URLs in public project metadata.
- Avoid logging tokens, signed URLs or private user media content.
- Lazy-load timeline thumbnails and preview resources.
- Release media elements, object URLs, audio contexts and recording streams on cleanup.
- Use virtualization or bounded thumbnail rendering for long timelines.
- Keep mobile memory use in mind; 4K editing/export must be capability-aware.
- Respect reduced-motion preferences and accessible keyboard/touch controls.

## 10. Failure handling

- Interrupted navigation restores the last saved project and pending handoff.
- Missing media references appear as recoverable offline/missing-media clips; they must not crash the workspace.
- Cloud save failures preserve local recovery and show a retry path.
- Export failures preserve the editable project and do not overwrite the original.
- Unsupported codecs/profiles are reported before or during export with a clear alternative.
- Invalid or stale handoff snapshots are rejected safely and return the user to Creator Studio with their original media intact.
- Duplicate return events must be idempotent.

## 11. Testing and acceptance criteria

### Visual and responsive
- Tablet/landscape layout matches the reference composition: media browser, large preview, inspector and multi-track timeline.
- Portrait layout preserves the same workspace capabilities through collapsible panels and compact timeline.
- No primary controls are clipped, overlapped or unreachable at supported breakpoints.
- Dark visual language, panel density and hierarchy remain consistent with the reference images and NEXORA brand.

### Functional
- Mixed photo/video projects can be created, saved, reopened and edited.
- Timeline selection, reorder, trim, split, duplicate and delete preserve stable identities.
- Photo tools affect preview and exported output.
- Video trim/filter/speed/audio settings affect preview and exported output to the extent supported.
- Text, overlay and audio tracks can be added, edited and removed.
- Undo/redo reverses and reapplies supported operations.
- Cloud autosave and device recovery round-trip project metadata.
- Offline edits synchronize without silent data loss.
- Creator Studio intake and timeline launch points open the internal editor with a valid snapshot.
- Return updates the correct COVER or track/slot exactly once.
- Original media remains recoverable after failed editing/export.
- Export options shown in UI match actual encoder/device capabilities.

### Regression
- Existing Create/Edit, Creator Studio, carousel editor, AdvancedVideoStudioEditor, draft save/restore, media upload, review framing and publishing flows remain functional.
- Existing fixed Creator Studio action dock and stage navigation are not redesigned or displaced.
- Existing feed and media playback contracts remain unchanged.

### Verification
- Add unit tests for project serialization/migrations, timeline operations, undo/redo, snapshot validation, idempotent return, offline/cloud conflict handling and capability selection.
- Add component tests for responsive panel behavior, timeline interaction and creator handoff.
- Run targeted tests, relevant existing regression tests, lint and production build.
- Review GitHub Actions results before merge.
- After merge, confirm Vercel production deployment reaches READY before calling the feature deployed.
- Do not claim real device 4K export, offline sync or end-to-end media publishing without tests that exercise those paths.

## 12. Scope boundaries and implementation sequence

Implement as three separately reviewable stages, all within the Chrono Editor feature:

1. Foundation and safe Creator Studio integration.
2. Core editing tools and creative tracks.
3. Professional production controls and capability-aware export.

Do not replace the existing Create route, rewrite the feed/player, introduce an independent account/media store, or add unrelated Creator Studio redesigns.

## 13. Open implementation details to resolve during planning

These are engineering decisions, not unresolved product choices:

- Exact route path and navigation entry points, following the current TanStack Router conventions.
- Final project persistence schema after inspecting existing creator_drafts and storage tables.
- Browser/device export implementation and whether a server-side encoder already exists.
- Supported audio/video codec matrix and fallback behavior.
- Exact breakpoints and panel resizing implementation based on existing responsive tokens.
- Migration strategy for any project schema evolution.
