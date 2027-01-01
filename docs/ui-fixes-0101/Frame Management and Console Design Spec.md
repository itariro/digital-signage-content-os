# Frame management and console design spec

For `itariro/digital-signage-content-os` (mural v0.13.1), checked against `main` on 1 January 2027. It builds on your draft and keeps its numbering.

## What the code changes about the brief

| Draft assumes | What exists | Effect on this spec |
| --- | --- | --- |
| Video walls are new | Multi-frame canvas: slots, row/column/grid, bezels, deploy, clock sync, scenes | Extend canvas. No second wall system |
| Virtual frames are new | A frame document with no enrolled device already works at `/frame/<id>` | Name it, show it, let it join walls |
| One schedule decides what plays | Canvas takeover, then Experiences (Bob), then schedule, then the On frame layout | The timeline must show overrides |
| Calendar with dates | Weekly recurring rules only: days, start, end. First match wins | Date navigation projects the weekly rules |
| One frame list | Frames popover reads frame documents; administration reads device enrollments | One directory (this is why you see 4 and 6) |

## 0. Fix first

1. **Schedule timezone.** With no Experiences timezone set, the decision engine evaluates schedule slots in UTC, and the display prefers its answer. At 11:33 in Melbourne a 06:00 to 18:00 slot does not match in UTC (confirmed with the schedule functions; not tested on a device). Kiosks should fall back to the host timezone. Hosted frames need an explicit timezone, shown and editable in Schedule.
2. **Public reads on the hosted console.** From code reading, `/api/store`, `/api/display/state` and `/api/canvas/state` have no authentication there, and `/api/canvas/state` returns every frame ID, as does GET on /api/frames. Anyone could list frames and read their content. Require a per-frame display token or device credential, require sign-in to list frames, and return only the caller's canvas members. Do this before promoting virtual frame URLs.
3. **Bezel shadow.** `var(--bezel)` is used by the editor canvas and preview but I found no definition.
4. **Frame edits.** `PATCH /api/frames` skips `mutateStore`, so the revision does not increase.

## Design system

Use what is in `app/globals.css` and `components/ui`. The reference images supply interaction ideas only, not colours, headers or button shapes.

| Element | Rule |
| --- | --- |
| Colour | Existing tokens only, light and dark. `primary` for selection and main action; `success`, `warning`, `destructive` for state |
| Type | Inter for UI, JetBrains Mono for IDs, times and metrics |
| Shape | `--radius` 6px; 1px `border`; no new shadows except floating surfaces |
| Controls | `Segmented`, `ToggleField`, `SelectField`, `SliderField`, `IconButton`, `EditorButton`; panel classes `.editor-panel*` |
| Status | Dot plus word, reusing `frame-admin/status-badge`. Never colour alone |
| Frame card | One shared component for picker, workspace, wall slots and schedule rows |
| Spacing | 16px panel padding, 12px between controls, 24px between sections |

**Frame card:** thumbnail at the frame's aspect and rotation, name, short ID, type (Physical, Virtual, Pending, Local), status, current layout, wall badge such as `Lobby · R1 C2`. Selected: 2px `primary` ring. Virtual: dashed border.

## 1 and 3. Layout settings panel

refer to docs/ui-fixes-0101/frame_management.001.jpeg for context (on control 1, 2,.. etc)

**Width:** `lg:w-72` (288px) becomes `lg:w-86` (344px), about 20% wider.

**Pinned header**, visible even when a widget is selected, so Save never disappears:

1. Layout name (control 1), full width.
2. Frame context (control 2): frame name, plus an On frame badge or a **Set on frame** button.
3. Actions (control 3): undo, redo, export on the left; Preview and Save on the right, with a visible unsaved marker.

Below it, scrolling and collapsible: Frame, Theme, Slideshow, Background, Weather location. With a widget selected, its inspector replaces these sections only.

**Top bar keeps** logo, frame picker and account. **Below `lg`** the panel is hidden, so the top bar keeps a compact Save and Preview there; the rest lives in the Properties drawer. Keyboard shortcuts are unchanged.

## 2. Frame picker

Replace the text popover with a panel of frame cards (2 columns, 1 on narrow screens), with search and filters: All, Physical, Virtual, Walls.

- Click switches the frame being edited (`/?frame=<id>`). The current popover cannot do this. Ask before discarding unsaved changes.
- Card menu: open display, copy URL, edit details, assign layout, remove.
- One directory API joins documents and enrollments, used by both picker and administration.

| Type | Definition |
| --- | --- |
| Physical | Enrollment that has checked in, with its document |
| Pending | Enrollment code issued, never checked in |
| Virtual | Document with no enrollment |
| Local | `home` on a kiosk |

Enrollments without documents and documents left by revoked devices appear under **Needs attention**, with repair or delete. Nothing is deleted automatically.

## 4. Video walls

In the UI, "Video wall" is the name for a canvas layout (`kind: 'canvas'`, stored in `canvas-library`). Existing canvases appear as walls without migration.

**Arranger**

- Presets 1×1, 2×2, 1×4, 2×4 (rows × columns) and custom rows and columns.
- Drag frame cards from a tray into slots; drag between slots to swap. Keyboard: pick up, arrows, drop.
- Each slot shows its number, frame and rotation.
- Empty cells for irregular walls: add optional `cell: {row, col}` to `CanvasSlot`. A hole is not a slot, so the rule that every slot needs a frame stays.
- Keep bezel, physical units, offsets and scale under Advanced.
- Keep Identify, Deploy, Release and the readiness checklist.

**Limits.** Today: 16 slots, 8 columns, 32,000 canvas pixels per side. Raise to 64 slots (also `marker` and `count` in the schema) and 16 columns, then load test before going higher. "Any size" is not a safe promise until measured. `/api/canvas/state` currently reads all frame documents on each poll; select only ID and size columns first. Older devices will reject larger walls, so block deploy to them by version.

**Virtual members.** Deploy currently requires enrolled devices. Allow a virtual frame if a screen is opening its URL and has reported recently; key its canvas state by frame ID. Its sync quality reads **Unverified** until measured. A virtual frame no screen has opened can be arranged but not deployed. A frame stays limited to one live wall.

## 5. Schedule timeline

Refactor `schedule-panel.tsx`; open it in the large drawer. The stored rules and `resolveDisplay` stay as they are.

**Views**

- **Week** (default, one frame): seven day columns, 24 hour rows, layout blocks with thumbnails.
- **Day** (console): Gantt rows per frame or wall, time across, as in your TV guide reference.
- Date strip with previous, next and Today; a now line; the frame's timezone in the header.

**Blocks**

| State | Look |
| --- | --- |
| Active | Solid `primary` border, Now label |
| Upcoming (next change today) | `accent` fill, Next label |
| Scheduled | `card` fill |
| Shadowed by an earlier rule | Hatched, with the winning rule named on hover or focus |
| Default (no rule) | Muted On frame layout |

Night mode is a shaded band. When Experiences is on, show a banner: "Bob can override this schedule", with a link. Do not draw future Bob choices, since they depend on live conditions. During a live wall takeover, say so.

**Editing**

- Drag empty space to create; drag or resize blocks, snapping to 15 minutes. The side form allows exact minutes.
- A rule covering several days moves on all of them. Offer **Only this day**, which splits the rule (the 24 rule limit applies).
- Overnight rules draw as two joined pieces and belong to the start day.
- Priority is an ordered list beside the calendar; drag to reorder, since first match wins.
- Keep immediate save; add Undo to the confirmation. Correct the copy that says 30 seconds: the display polls every 3.
- Fix Open frame display so it opens the selected frame, not `/frame`.

**Date-specific rules:** start and end dates per rule. Older kiosks without the `schedule-dates` capability are blocked from saving or receiving dated rules.

## 6. Preview and workspace

| Mode | Centre | Right panel |
| --- | --- | --- |
| Single frame (`INSTANCE_ID` set) | Current editor, unchanged | Layout settings |
| Console | Frame grid, with an editor toggle | Selected frame: Layout, Albums, Schedule, Details |

- Grid sizes S, M, L; group by wall; same filters as the picker.
- Click selects. Edit layout or double-click opens the editor; a back control returns to the same scroll position.
- Albums and layouts belong to each frame today, so the panel edits that frame's own. A shared library is out of scope.
- A wall member shows its wall name, position and a link to the arranger.
- Device health and commands stay in Frame administration, linked from Details.

**Performance.** Each preview renders the full 1080×1920 widget tree. Render only visible cards, freeze clocks and slideshows in thumbnails, animate only the selected one, and fetch the grid with one request, not polling per frame. Label thumbnails "Preview": devices send no screenshots.

## 7. Quality bar

- All actions work by keyboard; touch targets at least 40px on touch screens.
- Every list has loading, empty, error and offline states.
- Existing `FrameStore` data loads unchanged; new fields are optional.
- Some shell tests assert on source text and will need updating with phase 1. Add direct tests for `resolveDisplay` and overnight slots; I found none.

## Delivery order

| Phase | Scope | Done when |
| --- | --- | --- |
| 0 | Section 0 fixes | A slot fires at the right local time; frame IDs cannot be listed anonymously |
| 1 | Panel width and header | All controls from 1 to 3 work at desktop and mobile widths |
| 2 | Directory, frame card, picker | Picker and administration counts reconcile |
| 3 | Console workspace | 50 frames scroll smoothly on a target laptop |
| 4 | Schedule timeline | Timeline matches what the display plays for the same time |
| 5 | Wall arranger, virtual members, limits | 2×4 mixed wall deploys and releases; 8×8 load test recorded |

## Decisions for you

The spec assumes these answers:

1. Virtual frames can join a live wall only once a screen opens their URL.
2. 64 frames is enough for the first release.
3. Date-specific rules ship with the schedule timeline; incompatible kiosks are blocked.
4. Your example ID `ohjxxOI53o-C` shows as the enrolled `oculus-02` in your screenshot, so any frame URL may be opened by another screen, not only virtual ones.
