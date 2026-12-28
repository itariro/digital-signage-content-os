# Local Frame Output Preview and Self Dashboard Design

- **Date:** 2026-12-29
- **Status:** Approved in brainstorming, updated after PR #78 merged, awaiting spec review
- **Scope:** Make the frame's own management UI show enrollment, the content the
  frame is actually displaying, and a self-service health dashboard that reuses
  the hosted console dashboard components with local frame data.
- **Related:** `docs/canvas.md`, `docs/operations.md`,
  `docs/superpowers/specs/2026-11-24-multi-frame-canvas-design.md`,
  `docs/superpowers/specs/2026-10-25-frame-enrollment-design.md`

## 1. Problem

A frame enrolled to a console can be assigned to a live multi-frame canvas. The
display route at `/frame/home` handles this correctly: it polls
`/api/canvas/state?frame=home` and renders `CanvasStage` when a canvas deployment
or identify is active. The frame's own management UI on the management port does
not.

The local editor always renders the local `FrameStore` layout and album. The
Preview overlay also renders the local layout. `GET /api/frames` returns only
the local layout and local layouts list, with no enrollment or canvas state.
The frame directory therefore reports the local layout while the physical screen
shows the console's canvas, album, slot, or identify markers. Operators see a
mismatch between the screen and the portal.

The local portal also does not show whether the frame is enrolled, which console
it syncs with, or whether the current output comes from a remote console.

PR #78 merged the hosted console fleet dashboard, frame administration views,
and resizable editor drawer. That dashboard is console-only: its APIs
(`/api/instances/*`) are blocked on frames, and local frames still have no
health or performance view in their own management UI. The frame already
collects the needed telemetry and sync state locally, so the local portal can
reuse the same dashboard components with local endpoints instead of building a
second dashboard.

## 2. Decisions

1. **Keep the console dashboard from PR #78 as the hosted deliverable.** Reuse
   its components for the local frame portal. Do not change hosted console
   fleet views, remote command APIs, sync ownership, or canvas deployment
   behavior in this work.
2. **Use the display renderer for previews.** Preview the canvas with the same
   `canvasRenderModel`, canvas clock, deadline handling, and `CanvasStage` that
   the live display uses. Do not create a second canvas renderer.
3. **Never post display reports from previews.** Opening a portal preview must
   not mark a canvas revision as rendered or report viewport or FPS as if the
   display had reported them.
4. **Make the main editor truthful by default.** When a remote canvas is live
   or identifying, the local editor's main surface shows the live output by
   default. A toggle switches to editing the local layout while the status strip
   stays visible. Scheduled canvases keep the editor visible with a countdown
   status because the screen still shows the local layout.
5. **Keep local editing available.** The frame's local layouts, albums, and
   settings remain editable. A live canvas overrides them only while the
   takeover is active.
6. **Use additive API changes.** Extend `GET /api/frames` with optional
   `output` and `enrollment` fields. Existing consumers keep their current
   shape and behavior. Reuse `GET /api/canvas/state` for full canvas state.
7. **Fail visibly, not silently.** If the canvas state request fails, keep the
   local editor usable and show that the portal could not confirm the live
   output. Do not silently present the local layout as the screen content.
8. **Do not expose credentials.** Enrollment metadata may include the instance
   id, console origin, sync enabled state, last sync time, and last sync error.
   Never include `SYNC_TOKEN`, `FRAME_ADMIN_SECRET`, password hashes, or cookies.
9. **Reuse the console dashboard components for a single local frame.** In local
   mode the frame lists itself as "This frame" instead of an enrolled fleet. The
   telemetry, hardware metrics, technical metadata, command toolbar, and recent
   commands stay in place, backed by local telemetry, sync state, canvas state,
   and local command history.
10. **Local dashboard actions execute on the local frame.** Use the existing
    local command executor and local SQLite `instance_commands` table. Do not
    route local actions through the hosted console command queue. Conflict
    resolution stays on the console; local sync errors remain clearable locally.

## 3. Architecture

### 3.1 Output summary service

Add a server-side service that describes what a frame is currently showing.
It accepts a frame store, its canvas state row, and a timestamp, and returns a
summary of the effective output:

- `local`: no active or identifying canvas. Report the resolved local layout
  from the schedule and its album.
- `scheduled`: a pending canvas deployment with a future effective time, or an
  active deployment in pre-roll. Report the canvas name, album name, slot
  marker, and effective time. A pending deployment leaves the local layout on
  screen; an active pre-roll shows the canvas background and marker.
- `canvas`: a live canvas takeover. Report the canvas id and name, album name,
  deployment revision, slot id and marker, effective time, and release time.
- `identify`: an active identify request. Report the canvas name, marker, count,
  and expiry time.

Use the same promotion and deadline rules as `resolveCanvasTakeover` and the
display route: an elapsed pending deployment owns the slot, a released
deployment is ignored, and an expired identify is ignored.

Add a local enrollment summary for a provisioned frame. It reports whether
`INSTANCE_ID` is configured, the instance id, the console origin derived from
`SYNC_ENDPOINT` without credentials or path secrets, whether the sync
credentials are present (`paired`), whether `SYNC_ENABLED` allows sync, and the
in-memory sync state (`lastSyncAt`, `lastError`, `running`). Return `null` when
the process is not a provisioned local frame.

### 3.2 Frame list API

Extend each item from `GET /api/frames` with an `output` object. The frame
identifier maps through `remoteEntityId` when reading `canvas_state`, matching
the existing display and sync identity rules.

Include `enrollment` on the local home frame only when the process is a
provisioned frame with `INSTANCE_ID`. Other frames and console requests keep
the current response fields.

Response shape additions:

```ts
type FrameOutputSummary = {
  mode: 'local' | 'scheduled' | 'canvas' | 'identify'
  layoutId: string | null
  layoutName: string | null
  albumName: string | null
  canvasId: string | null
  canvasName: string | null
  canvasRevision: number | null
  slotId: string | null
  marker: number | null
  count: number | null
  effectiveAt: number | null
  releaseAt: number | null
  identifyUntil: number | null
}

type LocalFrameEnrollmentSummary = {
  instanceId: string
  endpointOrigin: string | null
  paired: boolean
  syncEnabled: boolean
  lastSyncAt: string | null
  lastError: string | null
  running: boolean
}
```

### 3.3 Shared canvas preview component

Add a client hook for the local portal that polls
`/api/canvas/state?frame=<id>` every five seconds and schedules a re-render at
the next canvas deadline from `nextCanvasDeadlineMs`. It mirrors the display's
use of `useCanvasClock` and `canvasRenderModel`.

Add `CanvasOutputPreview`, which renders the canvas exactly as the display does:

- Measure its container with a resize observer.
- Pass the measured viewport to `CanvasStage` through a new optional `viewport`
  prop. When the prop is absent, `CanvasStage` continues to use the window
  viewport.
- Pass the canvas clock, synced time, night mode, frame id, and render model.
- Do not call `/api/canvas/report` or `/api/canvas/state` reporting parameters.
- Render a centered contain-fit view on a black background, matching the
  display's fit behavior.

When the canvas model is null, the portal falls back to the existing
`FrameScene` renderer.

### 3.4 Local portal preview UI

The editor shell now uses the resizable `EditorDrawer` introduced in PR #78.
Keep the status strip and the live-output surface inside the canvas area, below
the drawer layer, without changing drawer sizing, layering, theme, rail, or
keyboard behavior.

**Status strip**

Show a status strip in the local editor when the frame is enrolled or has
canvas activity. It contains:

- Enrollment line: enrolled instance id, console origin, and sync state, for
  example "Enrolled as frame-abc at console.example.com" and "Synced 2m ago" or
  "Sync paused" or the last sync error.
- Source line: the effective output, such as "Screen: local layout Morning,
  album Favourite places", "Screen: canvas Wall, album Sync Check, slot 2 of 3",
  "Canvas Wall starts in 42s, screen still shows Morning", or "Identifying canvas
  Wall, slot 2 of 3".
- A warning if canvas state could not be read, with the local layout still
  visible underneath.

Visibility depends on enrollment or canvas activity, not `canManageFrames`,
because production frames do not have console frame administration access.

**Main editor surface**

In the local frame portal:

- If output is `canvas` or `identify`, show `CanvasOutputPreview` in the main
  canvas area by default, with an "Edit local layout" button in the status
  strip. Selecting it shows the existing editable `Canvas`.
- While editing the local layout under a live canvas, keep the status strip and
  show that the screen is still showing the canvas.
- If output is `scheduled` or `local`, show the existing editable `Canvas`.
  A scheduled canvas switches to live output when its effective time arrives.

The hosted console editor keeps its current behavior in this change.

**Preview overlay**

The Preview button shows the actual screen output:

- For `canvas` or `identify`, render `CanvasOutputPreview`.
- Otherwise render the existing local `FrameScene`.
- The overlay title names the actual source, layout or canvas, and album.
- Skip the local display-decision preview request when the canvas is already the
  active output.

**Frame directory**

In the frame switcher popover:

- Show the enrollment line for the local home frame.
- Show the current output line, including canvas name and album when applicable,
  and the slot marker.
- Keep the local layout selector, labeled as the local layout, with a note when
  a live canvas is overriding it.
- Poll the frame list every 10 seconds while the local portal is open so
  enrollment and output metadata stay current.

### 3.5 Local frame dashboard reuse

Add a local dashboard that reuses the PR #78 components instead of duplicating
them. The shared components gain an optional local mode or endpoint props:

- `FrameAdminDashboard` and `FrameFleetSidebar` use the local fleet endpoint and
  show a single frame headed "This frame" on local instances. Hide fleet filters
  and the console administration tools menu in local mode. Hosted console
  behavior stays unchanged.
- `DashboardTab` uses the local status and action endpoints in local mode. It
  keeps the same polling cadence, metric history, overview cards, hardware
  metrics, command toolbar, recent commands, and technical metadata. Local mode
  changes only action success wording, hides console-only conflict resolution,
  and keeps Clear Sync Errors.
- `FrameDashboardHeader` shows "This frame" as the title in local mode, with the
  enrolled instance id and local frame revision or resolution below it.

**Navigation**

Add a local-only rail entry labeled "This frame" when `INSTANCE_ID` is set. It
opens the shared dashboard inside the existing full-width `EditorDrawer` frame
configuration. On a single-frame instance this replaces the console Frames entry
so production and development local frames both open the local dashboard. The
hosted console Frames entry and its administration views stay unchanged.

**Local API routes**

Add frame-local routes under `/api/admin/frame`:

- `GET /api/admin/frame/fleet`: returns `{ frames: [summary] }` with the single
  local frame summary shape used by `useFleetFrames`.
- `GET /api/admin/frame/status`: returns `InstanceDashboardData` for the local
  frame.
- `GET /api/admin/frame/actions`: returns recent local commands.
- `POST /api/admin/frame/actions`: validates an action with
  `commandActionSchema`, records a local command, schedules execution, and
  returns `202 { command }`.
- `POST /api/admin/frame/actions/[commandId]/cancel`: cancels a pending local
  command.

These routes are available only when the process is a provisioned local frame
with `INSTANCE_ID` set. They answer `404` on the hosted console and on the
display port through the existing frame gate. Mutating routes stay behind the
existing frame-admin session gate on the management port. They must not call or
open `/api/instances`.

**Local data sources**

Create a local frame service that builds the dashboard shapes without adding a
local `instances` row or changing sync identity:

- Fleet summary and telemetry use `collectFrameTelemetry()` for CPU, memory,
  storage, uptime, health checks, app version, sync status, queue depth, and
  conflict count. The connection state for the frame's own portal is `online`.
- Frame details come from the local home frame document row. Instance identity is
  `INSTANCE_ID` when present, otherwise `home`.
- Sync state uses the existing sync client state and queue helpers already used
  by `/api/sync/status` and `/api/health`.
- Canvas summary uses the local canvas state row for the instance identity.
- Open conflict count uses the local sync queue conflict count, matching the
  local conflict model.
- Telemetry details may include the enrollment console origin for technical
  metadata, without secrets.
- When the latest completed local `app_update_check` command reported update
  data, merge its `updateAvailable` and `latestVersion` into the dashboard
  telemetry so the update controls reflect the check.

**Local command execution**

Reuse the existing SQLite `instance_commands` table and the local command
executor in `lib/kiosk/remote-commands.ts`. The local frame id is the command
`instanceId`.

- A POST action inserts a pending command with `createdBy` set to the local
  operator identity, then runs it after the response with the submitted action
  and payload.
- The runner marks the command running and delivered, calls the local command
  executor, then records completed or failed with result, stdout, stderr, and
  error.
- `sync_now`, diagnostics, checkpoint, clear sync errors, logs, update check,
  restart, update apply or rollback, display reload, and device reboot use the
  existing local action behavior and safety text.
- Cancellation applies only while a command is pending. Running commands are
  not cancellable because the helper has already been invoked.
- Local commands never send telemetry or command delivery calls to the console.
  The console command queue remains unchanged.

### 3.6 Shared privacy and compatibility

Do not add database migrations. The local SQLite schema already contains the
canvas state, command history, and sync queue tables this design uses. Do not
change sync push and pull behavior, frame identity translation, or canvas state
storage.

## 4. Error handling

- A failed `/api/canvas/state` request leaves the local editor and preview
  usable and shows "Unable to confirm live output" in the status strip.
- Unknown or malformed canvas state is ignored by the summary service and
  treated as no canvas activity.
- Missing sync environment variables produce an enrollment summary with
  `paired: false` rather than hiding the frame.
- `CanvasStage` returns nothing when the measured viewport is zero.
- The portal does not fall back to showing a live canvas if the canvas state
  request is still loading. It shows a loading note until the first response.
- Local dashboard fleet and status requests render the same loading, permission,
  and error states as the console dashboard. A failed status request keeps the
  dashboard usable with a visible error.
- A local action validation error returns `400`; execution failure is stored on
  the command record and shown in Recent Commands and the toolbar toast. The
  dashboard never reports a failed command as completed.
- If a local command process is interrupted before recording a result, the next
  dashboard load marks stale running commands failed with an explicit message
  that the action may have executed, matching console recovery behavior.

## 5. Testing

### Unit and route tests

- Each output mode: local, scheduled, live canvas, elapsed pending promotion,
  release cutoff, expired identify, active identify.
- Enrollment summary with paired, paused, unpaired, and last-error states, plus
  a check that tokens and secrets never appear.
- `GET /api/frames` includes output metadata and local enrollment while keeping
  existing frame fields and console behavior.
- Local fleet and status services build the shared dashboard shapes from local
  telemetry, sync state, queue counts, frame row, canvas state, and command
  history.
- Local action queue records pending, running, completed, failed, and cancelled
  commands and executes through the existing local command executor with
  injected test dependencies.
- Local routes return `404` when `INSTANCE_ID` is unset or on the display port;
  management reads work and mutations require the admin session.
- `CanvasStage` uses the supplied viewport prop when present and the window
  viewport when absent.
- Preview rendering does not post canvas reports.

### Component tests

- Status strip renders enrollment, source, countdown, identify, and error states.
- Main canvas defaults to live output for live canvas and identify, and switches
  to the editor through the toggle.
- Preview overlay chooses canvas preview for live canvas and local scene
  otherwise, with matching titles.
- Frame directory renders enrollment and canvas output, and keeps the local
  layout selector available.
- Shared dashboard components in local mode show "This frame", hide console
  admin tools and filters, load local endpoints, and keep existing console mode
  tests passing.
- Local "This frame" rail entry opens the dashboard drawer on a single-frame
  instance and hosted console behavior stays unchanged.

### Runtime evidence

Use a local SQLite instance with `INSTANCE_ID`, `SYNC_ENDPOINT`, and
`SYNC_TOKEN` configured, a local layout, and seeded canvas state. Capture the
local management UI and `/frame/home` before and after:

- Before: `/frame/home` shows the canvas; the portal editor and Preview show the
  local layout and no enrollment; there is no local "This frame" dashboard.
- After: portal status names the enrollment and canvas source; the main canvas
  and Preview match `/frame/home`; the frame directory shows the canvas and
  album; the "This frame" dashboard lists one frame with live telemetry, sync
  state, canvas state, actions, and command history.

Run `npx tsc --noEmit`, targeted Vitest suites, the full Vitest run with the
existing Postgres-dependent caveat, and `pnpm build`. Keep the PR #78 editor
shell, drawer, visual consistency, frame admin, and canvas admin tests passing.

## 6. Out of scope

- Changing the hosted console fleet dashboard delivered by PR #78.
- Hosted console frame administration and remote command queue.
- Enrollment code rotation, conflict resolution, or audit views on local frames.
- Sync protocol, canvas deployment, canvas geometry, and scene rendering.
- Changing local frame authentication or the management port gate.
