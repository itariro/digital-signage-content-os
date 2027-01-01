# Frame workspace and video wall design

**Date:** 2027-01-01

**Goal:** Integrate the console workspace into the existing app shell, make selected-frame information more useful, and provide a flexible Canvas-backed video-wall arranger.

## Scope and delivery order

Deliver this as two independently testable subprojects:

1. **Workspace shell and frame views:** share the console shell between workspace and editor views; improve the asset directory and add actions; replace the selected-frame tabs with Preview, Schedule, and Performance.
2. **Video-wall authoring:** extend the existing Canvas management and deployment flow with named, configurable wall arrangements. This phase also completes active Canvas-slot previews.

The workspace may link to Canvas management before wall authoring is complete. A wall action must not create a second wall data model.

## 1. Shared console shell and asset directory

### Shell

The console workspace and frame editor use one app shell with a shared top bar and a view-aware app sidebar. Move the workspace content into the existing editor shell instead of returning a separate full-screen layer from `Editor`. Keep the directory and selected-frame details as inner workspace panes.

The app sidebar shows Workspace, Canvas management, frame administration, and Theme while the workspace is active. In the editor it shows the existing editor sections, including Layouts, Albums, Fonts, Canvas, Schedule, and other available sections. Keep account controls and the app identity in the shared top bar. Preserve the single-frame kiosk editor flow.

### Directory and actions

Keep All, Physical, Virtual, and Walls as directory filters. Canvas is a navigation action to the existing Canvas management view, not another frame type or filter.

Place the search field and Add split button together in the existing `InputGroup`. The primary Add action opens virtual-frame creation. Its menu opens physical-frame enrollment or Canvas management for wall creation. Reuse the current frame and enrollment APIs and surface authorization, validation, and network failures in the existing inline-message or toast patterns.

Each directory item shows both its frame type and operational status. Use existing semantic color tokens for type and status, with visible text labels so color is never the sole identifier. Keep current search, selection, frame grouping, and directory loading/error/empty behavior.

## 2. Selected-frame views

Replace the current Layout, Schedule, and Albums tabs with **Preview**, **Schedule**, and **Performance**. Layout and Albums editing remain available in the editor sidebar.

### Preview

Render a local preview of the selected frame's effective output, not a remote screenshot. Select the current output using the server-reported frame output and store data, respect the selected frame's orientation and resolution, and display the resolution. Do not expose layout-selection or editing controls in this tab.

Refresh the selected frame's preview data on a short interval without polling separately for every frame. Show freshness or offline context when the last known output may be stale. A live Canvas takeover previews that frame's assigned wall slot; the wall-authoring phase supplies and tests this rendering path.

### Schedule

Reuse the existing `SchedulePanel` and preserve its save behavior and frame-specific schedule data.

### Performance

Reuse the Frame Administration `DashboardTab` for enrolled physical frames, including its telemetry, connection and sync state, recent commands, and existing operational actions. Use local status data for a local frame. Virtual and pending frames show an explicit no-device-telemetry or awaiting-device state, never another frame's dashboard.

## 3. Canvas-backed video walls

### Model and authoring

Use a named Canvas layout in `canvas-library` as the video wall. Existing Canvas layouts appear as walls; do not add a separate wall entity, table, or migration.

The arranger provides 1×1, 2×2, 1×4, and 2×4 presets as starting points and supports custom row/column arrangements. Users can add empty cells for irregular layouts. Each occupied slot has one frame and a visible slot position; drag and keyboard interactions place, move, swap, or reassign frames. Keep rotation and the current bezel, physical-unit, offset, and scale settings available under advanced controls.

Retain the current canvas readiness, Identify, Deploy, Release, scheduling, and synchronized playback workflows. Enforce unique slot IDs, unique frame assignment within a wall, and at most one live wall per frame. A virtual frame can be arranged before it has a display, but it is deployable only after its display URL has opened and it has reported recently. Block deployment to incompatible device versions and explain readiness failures inline.

### Capacity

Support custom arrangements rather than limiting users to presets. For the first release, validate at most 64 slots and 16 rows or columns, within the existing 32,000-pixel canvas-side limit. Load-test larger arrangements before raising these limits; do not promise unlimited size. Keep the existing maximum wall dimensions visible in validation errors.

## Data flow and boundaries

- `ConsoleApp` continues to own in-place navigation and shareable URLs.
- `Editor` owns the common shell and chooses the workspace or editor sidebar for console views; the kiosk editor remains unchanged.
- `ConsoleFrameWorkspace` owns directory selection, selected-frame tabs, and workspace actions.
- `lib/frame-directory` remains the shared source for frame classification and filters.
- Frame creation and enrollment continue through their existing APIs and authorization boundaries.
- Canvas layouts, slots, and deployments remain owned by the existing Canvas library and service.
- Preview data comes from the selected frame's current store/output and, during a Canvas takeover, the active deployment and assigned slot. Fetch only the selected preview at the refresh interval.
- Performance data continues through the existing frame status and telemetry APIs.

## Failure states

Keep visible loading, empty, offline, unauthorized, and request-error states for each pane. Invalid arrangements, duplicate frame assignment, unavailable virtual displays, capacity violations, and unsupported device versions must prevent save or deploy and explain the reason. Failed frame creation, enrollment, schedule saves, and Canvas actions must remain errors rather than success-shaped fallbacks.

## Validation

### Workspace subproject

- Verify the shared top bar and view-specific app sidebar in both workspace and editor views, including the single-frame kiosk regression path.
- Test keyboard navigation and narrow viewport behavior for the shell, directory filters, InputGroup, and Add menu.
- Test virtual-frame creation, enrollment navigation, Canvas navigation, permission errors, and visible request failures.
- Test Preview selects the effective output, displays the correct orientation and resolution, refreshes only selected-frame preview data, and has no editing controls.
- Test the Performance tab for enrolled, local, virtual, and pending frames and verify it never shows mismatched telemetry.
- Verify Schedule retains its current frame-scoped save behavior.

### Video-wall subproject

- Test preset and custom grids, sparse cells, frame assignment and reassignment, unique membership, and keyboard operation.
- Verify a mixed physical/eligible-virtual 2×4 wall can be identified, deployed, and released through the existing Canvas service.
- Verify virtual frames without a recent display report and incompatible devices cannot be deployed.
- Test preview rendering for an active wall slot and verify the displayed frame position matches the deployment.
- Record an 8×8 performance/load test before considering larger limits.

## Non-goals

- Capturing or streaming screenshots from physical displays.
- Introducing a separate VideoWall persistence model or replacing Canvas deployments.
- Claiming unbounded wall capacity without measured load and device compatibility.
- Replacing the schedule model or changing the single-frame kiosk editor.
