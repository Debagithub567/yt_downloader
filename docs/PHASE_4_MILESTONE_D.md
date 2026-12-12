# Phase 4 Milestone D: interface and accessibility refinement

The home page presents the existing workflow as three sequential stages in
one centered panel: add media, choose format, and download. Media details appear
inside the format stage. Only the current stage renders, with one shared step
indicator above it. It keeps
the Milestone B controller and Milestone C bearer-protected download flow.
Only formats and quality choices returned or supported by the existing API
are displayed.

## Interface

The page uses a small set of shared colors, spacing, panel, field, and button
styles in `frontend/src/app/globals.css`. Source modes and output formats show
their selected state. Loading, cancellation, retry, failure, expiry, missing
output, and completed result states have distinct messages and actions. The
Download action is primary only after backend-confirmed completion.

The workspace uses a subtle grid, dark typography, purple actions, and small
video/audio illustrations built with CSS and SVG. The same centered panel is
used at every width; progress never moves into a sidebar. On mobile, the step
numbers sit above their labels. Source editing can return to the existing
format selection without reinspection if the source is unchanged.

Browser checks pass at 320, 375, 768, 1024, and 1440 px without horizontal
overflow. They verify format switching, source editing, and exclusive stage
rendering. A real YouTube Shorts inspection, 360p preparation, browser download,
and workflow reset also passed; ffprobe verified H.264 video and AAC audio.

## Accessibility

The page has a skip link, semantic headings and fieldsets, explicit labels,
visible selected states, native radio and file controls, 49 px primary button
height, and focus indicators. Focus moves to newly revealed inspection or job
headings and back to the source heading when starting over. Validation errors
are connected to the source input when relevant. Busy actions use disabled
controls and visible loading text.

The native `<progress>` element receives only backend-reported percentages.
When no percentage is available it remains indeterminate and has explanatory
text. A dedicated live region announces job state, stage, and attempt; it does
not include the changing percentage, so ordinary polling does not repeat the
announcement. Error and download messages use their own alert or status
semantics. Transitions and the loading spinner honor `prefers-reduced-motion`.

The frontend tests verify announcement stability and readable media values.
The production frontend build and 72 frontend tests pass. Browser visual
verification is complete; assistive-technology testing remains outstanding.
