# Canvas Night toggle placement

## Context

`components/editor/top-bar.tsx` renders the Night preview button in the editor header. The button only simulates the configured `schedule.night` values in the canvas and full-screen preview. It does not change the editor theme, the persisted schedule, or `canvasConfig.nightMode`.

The canvas already has a composition-guide strip below the preview with No guides, Thirds, and Safe area in one `Segmented` control at `components/editor/canvas.tsx:382-397`. Night is a separate boolean preview flag, so it belongs beside that strip rather than in a single-select group.

This spec covers the Night control move only. Aggressive storage management is a separate subproject with its own spec.

## Goals

- Move the Night preview control from the editor top bar into the canvas control strip beside the guide control.
- Keep Night independent from the guide selection so it can stay on while Safe area or Thirds is active.
- Preserve the current simulation semantics for both the embedded canvas and the full-screen preview.
- Preserve the button's accessible label, pressed state, icon, and adaptive label behavior.
- Update tests and older docs so the old placement does not return.

## Non-goals

- Changing `schedule.night`, `NightMode`, or night window evaluation.
- Changing the editor dark/light theme toggle in `components/editor/editor.tsx:539`.
- Changing `CanvasConfig.nightMode` or multi-frame canvas behavior.
- Moving `nightPreview` state out of `Editor`.
- Changing the full-screen preview overlay behavior.
- Storage cleanup, build shrinking, or kiosk CLI work.

## Decisions

- `Editor` keeps ownership of `nightPreview` at `components/editor/editor.tsx:88`. Moving state into `Canvas` would break the full-screen preview or require a new context for one boolean.
- `TopBar` loses `nightPreview`, `onToggleNight`, the Night button, and the `MoonStar` import if it becomes unused.
- `Canvas` gains `nightPreview: boolean` and `onToggleNight: () => void`.
- The canvas control strip gets an inner row that holds the existing guide `Segmented` and an `EditorButton` for Night. The guide `Segmented` keeps its three options. Night stays a separate pressed button.
- The Night button keeps `aria-label="Night preview"`, `aria-pressed={nightPreview}`, `variant="quiet"`, `MoonStar`, the active and inactive color classes, and the `hidden sm:inline` label wrapper.
- The existing `onPointerDown` stopPropagation guard stays on the control strip so the new button does not clear widget selection.
- `FrameScene` keeps `night={nightPreview ? night : null}`. `PreviewOverlay` keeps receiving `night={nightPreview ? store.schedule.night : null}` from `Editor`. Only the control location changes.
- Older specs and plans get a short supersession note. Their historical text stays intact.

## Changes

### `components/editor/top-bar.tsx`

- Remove `nightPreview` and `onToggleNight` from `TopBarProps` at lines 16-27.
- Remove the Night `EditorButton` block at lines 126-139.
- Remove the `MoonStar` import from line 3 if nothing else uses it.
- Keep `ThemeToggle` and every other header control unchanged.

### `components/editor/canvas.tsx`

- Add `nightPreview: boolean` and `onToggleNight: () => void` to `CanvasProps` at lines 62-72.
- Extend the lucide import at line 4 with `MoonStar` and the controls import at line 12 to `{ EditorButton, Segmented }`.
- At lines 382-397, wrap the guide `Segmented` and Night button in one flex row with `w-full max-w-sm` and a small gap. Let the `Segmented` keep the remaining width.
- Render the Night button with the same icon, label, classes, `aria-label`, `aria-pressed`, and handler used by the old header button.
- Keep the resolution line below the row.
- Keep the `onPointerDown` guard on the control strip.
- Keep the `FrameScene` night prop unchanged.

### `components/editor/editor.tsx`

- Keep `nightPreview` state at line 88 and the toggle callback at line 477.
- Remove `nightPreview` and `onToggleNight` from the `TopBar` call at lines 468-479.
- Pass both props to `Canvas` at lines 549-550.
- Leave the `PreviewOverlay` call at lines 630-640 unchanged.

### `tests/widget-bar-state.test.ts`

- Move the Night ownership and TopBar assertions at lines 29-38 to assert that `Editor` owns `nightPreview` and passes it to `Canvas`.
- Assert that `canvasSrc` contains `aria-pressed={nightPreview}` and `onClick={onToggleNight}`.
- Assert that `topBarSrc` no longer contains the Night preview control.

### `tests/editor-visual-consistency.test.ts`

- Move the exact `EditorButton` signature assertion at line 94 from TopBar to Canvas.
- Replace the TopBar `onToggleNight` requirement at lines 113-114 with a Canvas requirement.
- Keep the `onChange={onOverlayChange}` assertion at line 126.

### Older docs

- Add a supersession note at the top of `docs/superpowers/specs/2026-11-08-frame-editor-ui-redesign-design.md`, `docs/superpowers/plans/2026-11-08-widget-panel-hierarchy.md`, and `docs/superpowers/plans/2026-11-08-frame-editor-ui-redesign.md`.
- The note says the Night preview control now sits beside Safe area under this spec. Do not rewrite the old body text.

## Verification

- Capture the editor before code changes. Capture the same view after the move. Use `@vercel/before-and-after` with existing PNGs or URLs.
- Run `pnpm test`. Expect the moved source-shape assertions to pass.
- Run `pnpm build`. Expect no TypeScript errors and no new Turbopack warnings.
- In the captured view, confirm that Night and Safe area can both be active, that the full label appears at wide widths, and that only the Moon icon appears at narrow widths.
- Confirm the full-screen preview still responds to the relocated control.

## Risks

- The two source-shape tests check exact JSX text. Keep their edits aligned with the final markup.
- The adaptive label must keep `aria-label="Night preview"` so icon-only mode stays accessible.
- The control strip has limited width. Check narrow editor widths for wrapping before shipping.
- The full-screen preview uses the same flag. Do not move that wiring into `Canvas`.
- Older design docs explicitly place Night in the top bar. Add supersession notes before the PR so future agents do not reverse this change.

## Follow-up

Storage footprint work is intentionally out of scope. It gets its own design doc after this change ships.
