# NEXORA Creator Studio — Media Composer Design Specification

**Date:** 21 December 2026  
**Status:** Approved  
**Repository:** `samwelnyabari0-cmd/nexora-super-app`

## 1. Objective

Improve the Creator Studio media composer so creators can prepare single-media posts and mixed photo/video carousels through a reliable, mobile-first Matrix → Lens → Publish workflow. The editor must make framing and cover choices visible and ensure the choices shown in preview are the choices persisted and published.

Preserve the existing Creator Studio upload, storage reservation, draft, metadata, and publishing systems wherever possible. Extend existing behavior rather than introducing a parallel upload pipeline.

## 2. User workflow and navigation

### Matrix

- Matrix is the content selection and media intake stage.
- Choosing a content type must not automatically advance to Lens.
- The creator must select valid media before Lens becomes available.
- The stage navigation and forward/back controls must be clearly visible, including explicit forward arrows.
- Navigation must not allow users to bypass required media validation by tapping a later stage directly.
- Preserve the selected content type when navigating between stages.

### Lens

- Lens is the media editing stage.
- The stage must show a real crop viewport whose dimensions and behavior correspond to the selected aspect ratio.
- Support Original, Square (1:1), Portrait (4:5), Landscape (16:9), and vertical portrait (9:16) framing where applicable.
- Zooming and repositioning must affect the actual media framing used for upload/publishing, not merely a temporary preview transform.
- The preview must remain inside its framing viewport without overlapping controls or changing the layout unexpectedly.
- For carousels, each slide has its own framing settings and preview.

### Publish

- Publish retains shared post-level fields such as caption, tags, audience, collaborators, and existing validation.
- The creator can review the final media sequence and cover selection before publishing.
- Preserve existing draft save/restore and upload limits.

## 3. Mixed-media carousel

A single carousel may contain both photos and videos.

Each slide must support independent:
- Crop/aspect ratio selection.
- Zoom and focal position/repositioning.
- Preview of the final framing.
- Video cover/thumbnail selection where the slide is a video.

Carousel management must support:
- Reordering slides.
- Removing a slide.
- Replacing a slide's media.
- Duplicating a slide.
- Selecting the carousel cover.
- Identifying the active slide clearly while editing.

Editing one slide must not overwrite another slide's framing or cover settings. Shared caption, tags, audience, collaborators, and publish metadata remain post-level values.

## 4. Video thumbnail and cover settings

For every video slide, provide cover selection options:
1. Upload a custom cover photo from the device.
2. Choose a frame from the video.
3. Use an automatically generated thumbnail.

The creator must be able to preview the selected cover, crop/reposition it, replace it, and retain the choice when navigating between stages or saving/restoring a draft.

Use the existing cover state and cover-upload handling in the Creator Studio publish flow where possible. Custom cover uploads must use the existing storage reservation and upload pipeline; do not introduce a separate storage mechanism. Persist the selected cover URL and associated metadata through draft restoration and publishing.

## 5. Data and architecture compatibility

- Review the existing media framing helpers, upload utilities, draft cache, Creator Studio route, and mobile flow before changing interfaces.
- Preserve existing helpers and public interfaces unless a narrowly scoped extension is required.
- Existing media framing values include `original`, `1:1`, `4:5`, `16:9`, and `9:16`; keep normalization and compatibility behavior consistent.
- Inspect the current post persistence model and all feed/player consumers before changing the data shape.
- The current post model may store one framing configuration for a post even though mixed carousels need per-slide framing. Design a backward-compatible representation for slide-specific framing and cover metadata. Existing single-media records and existing feed consumers must continue to work.
- Do not assume a database migration is necessary until the current schema and consumer paths have been verified. If a migration is required, make it additive and provide safe defaults for existing records.
- Keep the existing storage reservation, media upload, thumbnail upload, and publishing flow authoritative.

## 6. Validation and error handling

- Prevent Lens and Publish progression when required media is missing or invalid.
- Validate each slide independently and surface actionable errors without discarding valid edits on other slides.
- Handle unsupported files, failed uploads, failed cover uploads, missing video frames, and draft restoration failures gracefully.
- A failed cover upload must not silently publish a stale or unrelated cover.
- Preserve retry behavior where supported and avoid duplicate uploads or duplicate publish actions.
- Maintain responsive touch behavior and avoid overlapping stage navigation, crop controls, slide controls, and bottom actions.

## 7. Accessibility and mobile usability

- Stage labels and forward/back arrows must be visually obvious and have accessible names.
- Selected aspect ratio, active slide, and selected cover must have clear selected states.
- Controls must be reachable and usable on narrow Android screens.
- Touch gestures for zoom/repositioning must not prevent access to ordinary buttons and navigation.
- Maintain the existing NEXORA visual language and avoid unnecessary UI duplication.

## 8. Acceptance criteria

1. Choosing a content type alone does not open Lens.
2. Lens is unavailable until valid media has been selected.
3. Stage navigation is clear, includes visible forward arrows, and cannot bypass validation.
4. Crop viewport visibly reflects the selected aspect ratio.
5. Zoom and repositioning affect the final published media framing.
6. A carousel can contain both photos and videos.
7. Every slide retains independent framing and preview settings.
8. Slides can be reordered, removed, replaced, and duplicated.
9. The creator can choose the carousel cover.
10. Video covers can be uploaded from the device, selected from a video frame, or auto-generated.
11. Video covers can be previewed, cropped/repositioned, replaced, and persisted through drafts and publishing.
12. Custom cover upload uses the existing reservation/upload pipeline.
13. Shared caption, tags, audience, collaborators, draft behavior, upload limits, and publishing metadata continue to work.
14. Existing single-media posts and feed playback remain backward compatible.
15. Relevant tests cover navigation gating, framing persistence, mixed-media slide operations, cover selection/upload, draft restoration, and publishing metadata.
16. No stage controls, crop viewport, slide controls, or footer actions overlap on supported mobile layouts.

## 9. Out of scope

- Replacing the existing media storage provider or introducing a second upload pipeline.
- Rebuilding the feed or video player architecture.
- Changing post-level publishing metadata semantics.
- Introducing paid media processing or external services as a prerequisite for core editing.
- Unrelated Creator Studio or application redesigns.

## 10. Implementation principle

Implement incrementally with tests around existing contracts. Verify current schema and all affected consumers before choosing a persistence shape. Preserve existing behavior for legacy posts, and do not claim completion until the relevant tests and build checks have been run and their results inspected.
