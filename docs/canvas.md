# Multi-frame canvas operator guide

A canvas makes several frames show one shared surface. Each frame keeps its own
layout and schedule. While a deployment is live, the frame shows its window of
the canvas instead. Releasing ends the deployment and returns the frame to its
own content. Nothing needs restoring.

## Setup

1. Enroll each screen as an instance from the Frame Directory. Follow the steps
   in `docs/operations.md`. Wait until each instance appears in the frame list.
2. Open the editor and choose Canvas from the rail. The drawer opens on Layouts.
3. Open the Albums tab and create an album. A new canvas album starts with one
   sync-test scene. Keep that scene first for calibration, then add a marquee
   scene with the text you want on the wall.
4. Open the Layouts tab and create a canvas layout. Choose Row, Column or Grid,
   set the bezel gap, then assign each enrolled frame to a slot. Marker numbers
   follow slot order.
5. Select the album in the layout. Check Problems before deploying.
6. Click "Identify". Confirm that the screens show markers 1, 2 and 3 in the
   order you expect.
7. Click "Deploy". The console chooses a shared start time far enough ahead for
   the slowest frame to pull the deployment. Frames switch at that time.
8. Open the Status tab. Confirm that each slot has a recent report, the same
   delivered and rendering revision, a clock quality of good or fair, and no
   problem labels.
9. When the sweep bar lines up across the bezels, disable the sync-test scene or
   set its duration short, then deploy again. Confirm that the marquee crosses
   both bezels on the live wall.

Use enrolled instances only. A slot with no frame stays unassigned until you
pick one. A frame can join one scheduled or live canvas at a time.

## Slots and sizing

Slot geometry can use pixels or physical units. Physical units measure each
screen so the console can compute the true wall size and the bezel gap. The
bezel mode controls what the wall preview shows between slots: the real bezel,
nothing, or a collapsed gap. Each slot can also rotate by 90, 180 or 270 degrees
for screens mounted sideways.

## Scenes and starter shows

A canvas album is a playlist of scenes. Four core scenes cover most walls:

- Marquee: scrolling text with measured line boxes.
- Bounce: a logo that moves between walls or corners and leaves a trail.
- Pong: a two-paddle rally with score.
- Sync-test: the sweep bar and slot markers used for calibration.

A 28-scene catalog adds the rest: gallery and mosaic walls, panorama, exhibit
and sprite parades, split-flap and kinetic type, lane marquees, wall clock and
countdown, gradient, colour field and light sweeps, flow lines, ripples,
Lissajous curves, moire, metaballs, matrix rain, starfield, fireworks, bouncing
balls, chase lights, snake, breakout, tile reveal and life. Every scene is a
pure function of time and seed, so playback stays deterministic and identical
on every frame.

New albums start with one sync-test scene for calibration. The Albums tab can
also create one of six starter shows (Hello Wall, Sync Check, Colour Study, Type
Parade, Arcade Night and Wall Clock). A starter show creates a matching canvas
album and layout in one step, so a new wall has something to show after its
first deploy.

The editor measures marquee text when the text or its font settings change and
stores the measured strip with the scene. New strips are limited to 16,384 px.
Existing strips up to the original 32,000 px limit stay valid so older albums
can still be saved and updated frames keep accepting their deployed snapshots.

## Composition

Scenes in one album can play as layers over a single shared timeline instead of
one after another. An album keeps up to three layers, each with its own scene
list, play order and crossfade time, and layers composite over each other, so a
marquee can run across the top of the wall while a gallery fills the rest.

An album also carries a palette and a transition. The palette (aurora, sunset,
mono, neon, forest, candy) maps scene colours to shared tokens, so one pick
recolours the whole wall. The transition (none, wipe, iris or chase) plays
wall-wide between scene changes, across every bezel at once, with a direction
and duration.

The Status tab hashes composition fields along with the rest of the album, so
editing a palette or transition marks the wall as having unpublished changes
until the next deploy.

## Clock setup

Every frame runs a dedicated clock probe against authenticated
`GET /api/sync/time` every 2 seconds, separate from sync pulls. The probe and
canvas poll each run on their own serial timer from the shared helper, so
repeated runs of each loop do not overlap. Measured offset and network delay use
the full four-timestamp exchange, so console processing time is removed from
the clock error. The first estimate applies immediately; later target changes
slew instead of jumping. Playback uses this synced clock so scenes line up
across bezels. A frame on an older console without `/api/sync/time` skips the
failed probe and keeps clock samples from normal sync pulls. The operating
system clock still needs network time, especially after a power cut.

When a site runs its own time server, `install-kiosk.sh --time-server HOST`
configures chrony to follow that host only and writes
`CANVAS_CLOCK_SOURCE=system` to `/etc/dscos/frame.env`. Frames in that mode
skip the console clock probe and apply no request-timing correction, because
chrony keeps the OS clock in step with the shared LAN source. Use the same
server for every frame on a canvas. The identify overlay shows `Clock OS`
instead of a sample quality, and the Status tab shows no sample. If chrony
cannot be enabled or restarted, the installer fails without switching clock
sources.

On a Debian kiosk, check network time with:

```bash
timedatectl status
sudo timedatectl set-ntp true
```

Wait a few minutes after boot before a deploy. Aim for clock skew at or below
20 ms on a LAN and at or below 50 ms through a WAN console. The sync-test scene
and the Status tab are the practical checks. A kiosk with a flat battery needs a
board battery replacement if its clock resets on every power loss.

The app drops clock samples with a round trip above 3 seconds. The authenticated
sync probe applies an ingress cap and a per-token quota before registry
authentication, so many kiosks do not share the public `/api/time` bucket. A
frame that has never reached the console falls back to its system clock. The
Status tab shows No sample in the Clock column until the first report arrives.

For local frame hosts, the browser corrects its clock to the frame host using the
request midpoint, so response latency is not mistaken for clock skew. Hosted
displays keep browser-local time unless an Experience timezone is set. Wall
Preview rejects error or malformed time responses and falls back to the local
clock.

## Calibration

1. Open the canvas layout during setup.
2. Add or keep a sync-test scene at the start of the album. The sweep bar
   crosses the whole canvas. Each slot shows its marker and rectangle.
3. Deploy and watch the bar cross each bezel.
4. If the bar jumps at a bezel, open the Status tab. Check Clock drift risk and
   the clock offset for the two frames on either side of that bezel.
5. Use "Identify" to match physical screens to slot numbers. Change slot order
   in the layout if the markers do not match the room.
6. Adjust the bezel gap in the layout when the visual gap differs from the
   physical gap. The sweep bar passes behind bezels by design.

For a fast local check without enrolled frames, use the demo route in the local
walkthrough below. It uses the same renderer as a kiosk and never runs the
console status route.

## Deploy, update and release

- "Deploy" creates a new deployment revision. The console sets `effectiveAt` in
  the future. Frames keep their old content until that time.
- Deploying again writes a pending deployment. Frames that stay on the canvas
  keep playing the active deployment until the new time, and pending
  deployments stay on the 5-second active poll. Frames that leave the canvas
  get a release time, so there is no blank gap.
- "Release" ends the deployment at a shared time. Releasing promotes a
  pending-only deployment to active with the shared release time, while an
  early release cancels a scheduled deployment without activating it. Frames
  return to their own layouts and schedules.
- Release, update, and member removal keep an earlier automatic cutoff instead
  of extending it, and an expired deployment stays stopped.
- "Identify" shows markers for a chosen number of seconds on draft, scheduled
  and live canvases. Markers follow slot rotation on the display and in
  previews. Deadline timers clamp delays to the browser timer limit, re-arm the
  remainder, and re-arm when a clock correction moves synced time backward.
- Scene choice and catalog repaints use the shared deployment frame grid, so a
  24 fps canvas advances one slot per paint instead of skipping slots on a
  faster display. Continuous scenes (marquee, bounce, pong and sync-test) and
  active wall transitions update every animation frame between grid slots, so
  mixed layers keep the same wipe front and catalog-only albums still animate
  their transition. Returning to pre-roll clears the previous scene so its
  marker can show.
- A timed replacement returns the frame to its own layout when it ends, and the
  frame directory ignores canvas deployments without a matching slot.
- Editing a layout or album does not change the wall. The Problems column shows
  Unpublished changes until you deploy again.

After each deploy, refresh the Status tab. Check that delivered and rendering
revisions match once `effectiveAt` has passed.

## Status columns

| Column | Meaning |
| --- | --- |
| Marker | Slot number from layout order. |
| Frame | Frame name and instance id. |
| Last seen | Age of the last display report. |
| Delivered | `canvas_state.revision` written by the console. |
| Rendering | Revision the display last applied. |
| Clock | Offset, uncertainty and quality from the frame report. |
| Viewport | Reported logical width and height. |
| FPS | Reported average frames per second. |
| Problems | Labels from the health checks below. |

The Status tab summary counts slots reporting inside the three-poll freshness
window used by the problem checks, 15 seconds at the default 5-second active
poll. A newly scheduled wall with no reports shows 0 instead of counting every
silent slot.

## Troubleshooting

### Frame missing

The instance was revoked or is no longer enrolled. Revoke cleanup removes its
canvas state row. Add a new enrolled frame to the slot, or remove the slot, then
deploy again.

### No report yet

The frame has never sent a canvas report. Check that it is enrolled, that sync
is enabled, and that its display page is open. Run `kiosk sync now` on the
frame. If the Status tab still shows no report, check `kiosk app logs`.

### Offline

The frame has not reported for more than three poll intervals, 15 seconds with
the default poll. Check network reachability and the app service with `kiosk
app health`. Playback continues from the last clock offset, so a temporary
network loss does not stop the show. The frame joins the current scene when it
returns.

### Out of date

The delivered revision is ahead of the rendering revision after `effectiveAt`.
Check that the frame can reach the console and that its local poll is running.
Deploying again repairs a partial write. Frames that joined late start mid
scene. That is expected.

### Clock drift risk

Clock uncertainty is above 50 ms or the derived quality is poor. Check network
time on the frame, round trip time to the console and WAN latency. Enable NTP
with `sudo timedatectl set-ntp true`, wait for a fresh sample, then check the
sync-test bar again.

### Wrong aspect ratio

The reported viewport is more than 1 percent away from 9 by 16. Check kiosk
rotation, screen mode and browser window size. `kiosk config set rotate right`
or `left` restores portrait. Restart the browser with `sudo kiosk-ctl restart`
after a rotation change.

### Unpublished changes

The library layout or album differs from the deployed snapshot. Deploy again
for a draft or live canvas. No change reaches a frame until you deploy.

## Environment

| Variable | Where | Default | Purpose |
| --- | --- | --- | --- |
| `CANVAS_POLL_ACTIVE_SECONDS` | frame service | `5` | Poll interval while the frame has a pending, scheduled, or live deployment or an identify request. `0` disables the fast active poll and falls back to the regular sync interval. |
| `CANVAS_POLL_IDLE_SECONDS` | frame service | `30` | Poll interval while the frame has no canvas work. `0` disables the idle fast poll. |
| `SYNC_INTERVAL_MINUTES` | frame service | `15` | Regular sync fallback used when an active or idle override is `0`. |
| `CANVAS_CLOCK_SOURCE` | frame service | unset | Set to `system` to play from the OS clock disciplined by a shared LAN time server and skip the console clock probe. |
| `CANVAS_DEMO` | local app | unset | Set to `1` to allow the demo route in production. |
| `SYNC_ENDPOINT`, `SYNC_TOKEN`, `INSTANCE_ID` | frame service | unset | Required for canvas delivery. Without them the display has no canvas row. |
| `CONSOLE_ADMIN_TOKEN` | console | unset | Operator token for `GET /api/canvas/status` and other console APIs. |

The Status tab polls every 5 seconds while it is open. Offline means 15
seconds without a report unless you change the active poll interval. The
console does not know each frame's environment, so the status view uses the
default 5 second interval for this label.

## Local walkthrough

1. Run the app with a SQLite database:
   `FRAME_DB_PATH=.data/canvas-demo.db pnpm dev`.
2. Create a demo wall:
   `curl -X POST 'http://localhost:3000/api/canvas/demo?frame=home&slot=a&identify=1'`.
3. Open `http://localhost:3000` and watch the marquee, bounce and sync test.
4. Clear the demo row:
   `curl -X DELETE 'http://localhost:3000/api/canvas/demo?frame=home'`.

The demo row is local and does not use the console status route.

## Checks

```bash
pnpm test
npx tsc --noEmit
pnpm build
```
