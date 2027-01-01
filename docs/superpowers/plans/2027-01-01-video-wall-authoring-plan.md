# Video wall authoring implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete the Canvas-backed video-wall workflow with explicit custom grid dimensions, visual slot assignment, keyboard and pointer rearrangement, and an accurate selected-frame preview during a live wall deployment.

**Architecture:** Keep Canvas layouts, state, and deployment services as the only wall model. Add persisted grid extents and a pure slot-placement helper, then build an accessible grid editor around the existing Canvas frame list and deploy workflow. Reuse the selected-frame `useCanvasOutput` and `CanvasOutputPreview` paths for live slot previews.

**Tech Stack:** Next.js 16 App Router, React, TypeScript, Zod, existing Canvas geometry/rendering, SWR, Vitest, Testing Library.

---

## Existing behavior to preserve

`CanvasSlot.cell`, sparse grid positions, 64 slots, 16 columns, geometry validation, virtual-frame eligibility, device capability gating, and Canvas deploy/release already exist. The current arranger has layout naming, row/column/grid selection, empty slots, frame selects, offset/scale controls, and a whole-wall `WallPreview`. Do not replace these services or repeat their data model. The implementation work is the visual grid and tray, persistent row extent, accessible slot movement, type-aware member information, and selected-frame live-slot rendering.

## File structure

- Modify `lib/canvas/schema.ts`, `lib/canvas/geometry.ts`, and `lib/canvas/service.ts` to persist and validate explicit grid row extents and apply existing large-wall capability checks to them.
- Create `lib/canvas/arrangement.ts` for pure preset and slot-movement operations.
- Modify `app/api/canvas/library/route.ts` and `hooks/use-canvas-library.ts` so the member tray receives physical/virtual types.
- Create `components/editor/canvas-admin/canvas-grid-editor.tsx` for grid presets, custom rows/columns, member tray, and slot assignment.
- Modify `components/editor/canvas-admin/arrangement-editor.tsx` and `components/editor/canvas-admin/layouts-tab.tsx` to integrate the grid editor and use video-wall labels.
- Modify `components/editor/workspace/frame-preview.tsx` to show the selected frame's active Canvas slot when a deployment or Identify is live.
- Reuse `hooks/use-canvas-output.ts`, `components/frame/canvas/canvas-output-preview.tsx`, `components/editor/canvas-admin/wall-preview.tsx`, and the existing Canvas deploy service.
- Add focused tests under `tests/`; preserve the current geometry, schema, virtual-deploy, and Canvas preview coverage.

## Task 1: Persist grid dimensions and preserve empty edge cells

**Files:**
- Modify: `lib/canvas/schema.ts`
- Modify: `lib/canvas/geometry.ts`
- Modify: `lib/canvas/service.ts`
- Test: `tests/canvas-grid-cells.test.ts`
- Test: `lib/canvas/__tests__/schema.test.ts`
- Test: `tests/virtual-frame-deploy.test.ts`

- [ ] **Step 1: Add failing geometry and schema tests**

In `tests/canvas-grid-cells.test.ts`, add a case where the final row and column are empty but the configured grid still retains its full dimensions:

```ts
it('preserves configured empty edge rows and columns', () => {
  const config = {
    ...makeConfig([slot('a', { row: 0, col: 0 })], 4),
    gridRows: 3,
  }

  const geometry = resolveGeometry(config)

  expect(geometry.width).toBe(4 * 1080)
  expect(geometry.height).toBe(3 * 1920)
})
```

In `lib/canvas/__tests__/schema.test.ts`, assert that `gridRows: 16` parses and `gridRows: 17` fails.

- [ ] **Step 2: Run the tests and verify they fail**

Run: `pnpm exec vitest run tests/canvas-grid-cells.test.ts lib/canvas/__tests__/schema.test.ts`

Expected: the new tests fail because `gridRows` is not currently part of the Canvas schema or geometry.

- [ ] **Step 3: Add the optional grid row field**

Add this field beside `gridColumns` in `canvasConfigSchema`:

```ts
gridRows: z.number().int().min(1).max(16).optional(),
```

Keep it optional so old saved Canvas layouts continue to parse. The inferred `CanvasConfig` type must expose it without changing existing serialized layouts.

- [ ] **Step 4: Include configured extents in grid geometry**

In `resolveGeometry`, preserve the larger of the configured and occupied extents when calculating the grid's total size:

```ts
const gridColumns = Math.max(
  config.gridColumns ?? 1,
  ...cells.map((cell) => cell.col + 1),
)
const gridRows = Math.max(
  config.gridRows ?? 1,
  ...cells.map((cell) => cell.row + 1),
)
const width = gridColumns * (cellW + gap) - gap
const height = gridRows * (cellH + gap) - gap
```

Use these dimensions only for `arrangement === 'grid'`; keep existing row and column geometry unchanged. Preserve the 32,000-pixel validation and sparse-cell calculations.

- [ ] **Step 5: Gate tall custom grids on the existing device capability**

Update `needsExtendedCapacity` in `lib/canvas/service.ts` to include `config.arrangement === 'grid' && (config.gridRows ?? 0) > 8`. Add a deployment test proving an enrolled member without `CAPABILITY_CANVAS_64` receives `E_DEVICE_OLDER` for a 9-row grid.

- [ ] **Step 6: Run geometry and deployment tests**

Run: `pnpm exec vitest run tests/canvas-grid-cells.test.ts lib/canvas/__tests__/schema.test.ts tests/virtual-frame-deploy.test.ts lib/canvas/__tests__/deploy-guard.test.ts`

Expected: old layouts still parse, empty grid edges retain dimensions, invalid row limits fail, and incompatible devices remain blocked.

- [ ] **Step 7: Commit grid extents**

```bash
git add lib/canvas/schema.ts lib/canvas/geometry.ts lib/canvas/service.ts tests/canvas-grid-cells.test.ts lib/canvas/__tests__/schema.test.ts tests/virtual-frame-deploy.test.ts
git commit -m "Persist custom video wall grid dimensions" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 2: Add pure preset and slot-placement operations

**Files:**
- Create: `lib/canvas/arrangement.ts`
- Test: `tests/canvas-arrangement-operations.test.ts`

- [ ] **Step 1: Specify preset and movement behavior in tests**

Create tests for the preset dimensions, moving a slot into a hole, swapping two occupied cells, and preserving frame/slot IDs:

```ts
it('swaps occupied cells without changing slot identity or frame assignment', () => {
  const config = makeConfig([
    { ...slot('a'), frameId: 'frame-a', cell: { row: 0, col: 0 } },
    { ...slot('b'), frameId: 'frame-b', cell: { row: 0, col: 1 } },
  ], 2)
  const next = moveCanvasSlot(config, 'a', { row: 0, col: 1 })

  expect(next.slots.map(({ id, frameId, cell }) => [id, frameId, cell])).toEqual([
    ['a', 'frame-a', { row: 0, col: 1 }],
    ['b', 'frame-b', { row: 0, col: 0 }],
  ])
})
```

- [ ] **Step 2: Run the new tests and verify they fail**

Run: `pnpm exec vitest run tests/canvas-arrangement-operations.test.ts`

Expected: FAIL because `moveCanvasSlot` and the preset helper do not exist.

- [ ] **Step 3: Implement typed pure helpers**

Export these signatures from `lib/canvas/arrangement.ts`:

```ts
export type GridPosition = { row: number; col: number }

export function moveCanvasSlot(
  config: CanvasConfig,
  slotId: string,
  destination: GridPosition,
): CanvasConfig

export function createGridPreset(
  config: CanvasConfig,
  rows: number,
  columns: number,
): CanvasConfig
```

`moveCanvasSlot` resolves implicit legacy cells before moving. Moving to an occupied cell swaps positions; moving to a hole leaves the source cell empty. Reject unknown slot IDs and out-of-range row/column values with an explicit error. `createGridPreset` sets grid mode, `gridRows`, `gridColumns`, and row-major cells for existing slots without changing slot IDs, frame IDs, offsets, or scale.

- [ ] **Step 4: Verify pure grid operations**

Run: `pnpm exec vitest run tests/canvas-arrangement-operations.test.ts tests/canvas-grid-cells.test.ts`

Expected: all movement and geometry cases pass, including legacy slots without explicit `cell`.

- [ ] **Step 5: Commit the arrangement helpers**

```bash
git add lib/canvas/arrangement.ts tests/canvas-arrangement-operations.test.ts
git commit -m "Add video wall grid placement helpers" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 3: Surface physical and virtual members in the canvas library

**Files:**
- Modify: `app/api/canvas/library/route.ts`
- Modify: `hooks/use-canvas-library.ts`
- Test: `tests/canvas-library-frames.test.ts`

- [ ] **Step 1: Add a failing API contract test**

Test that enrolled frames are returned with `type: 'physical'` and non-revoked frame documents without an enrollment are returned with `type: 'virtual'`. Assert `lastSeenAt` and `inCanvas` are preserved for both.

- [ ] **Step 2: Run the test and verify it fails**

Run: `pnpm exec vitest run tests/canvas-library-frames.test.ts`

Expected: FAIL because the current response does not distinguish physical and virtual members.

- [ ] **Step 3: Add the frame type to the API and client type**

Add `type: 'physical' | 'virtual'` to `CanvasFrame`. Add `type: 'physical'` to the enrolled-frame mapping and `type: 'virtual'` to the virtual-frame mapping in `/api/canvas/library`. Preserve the existing revoked-frame exclusion, presence state, and Canvas ownership summary.

- [ ] **Step 4: Verify the Canvas member contract**

Run: `pnpm exec vitest run tests/canvas-library-frames.test.ts tests/canvas-library-guards.test.ts tests/virtual-frame-deploy.test.ts`

Expected: the API distinguishes member type and the existing server deployment eligibility rules remain unchanged.

- [ ] **Step 5: Commit typed Canvas members**

```bash
git add app/api/canvas/library/route.ts hooks/use-canvas-library.ts tests/canvas-library-frames.test.ts
git commit -m "Label video wall members by frame type" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 4: Build the accessible visual grid arranger

**Files:**
- Create: `components/editor/canvas-admin/canvas-grid-editor.tsx`
- Modify: `components/editor/canvas-admin/arrangement-editor.tsx`
- Test: `tests/canvas-grid-editor.test.tsx`
- Test: `tests/canvas-arrangement.test.ts`

- [ ] **Step 1: Add failing preset and keyboard tests**

Render `CanvasGridEditor` with a 1×1 config. Assert each preset button calls `onChange` with the exact dimensions. Assert keyboard pickup, arrow movement, and Enter assign a frame to the focused cell. Assert a pointer drop uses the same assignment helper.

- [ ] **Step 2: Run the test and verify it fails**

Run: `pnpm exec vitest run tests/canvas-grid-editor.test.tsx`

Expected: FAIL because the visual grid and frame tray do not exist.

- [ ] **Step 3: Create the grid editor contract**

Use this component interface:

```tsx
type CanvasGridEditorProps = {
  config: CanvasConfig
  frames: CanvasFrame[]
  onChange: (config: CanvasConfig) => void
}
```

Render preset buttons for 1×1, 2×2, 1×4, and 2×4 plus row and column controls bounded to 1 to 16. Render a cell button for every configured coordinate, frame cards in an available-members tray, and a visible type/status label on each card. A pointer drag places a frame; dropping on an occupied cell swaps assignments. Keyboard users pick up a frame with Space/Enter, move the target with arrow keys, assign with Enter, and cancel with Escape. Keep a select-based reassignment control for touch and screen-reader users.

- [ ] **Step 4: Prevent duplicate assignment in the UI**

Disable or remove a frame from the available tray when it is already assigned to another slot in the same draft. Keep frames assigned to other live or scheduled Canvases disabled with the current `inCanvas` reason. Keep server schema and deploy validation authoritative.

- [ ] **Step 5: Integrate the grid editor**

In `ArrangementEditor`, render `CanvasGridEditor` when `config.arrangement === 'grid'`; preserve the existing row/column controls and all advanced offset, scale, rotation, bezel, physical-unit, album, preview, and readiness panels. Keep the existing per-slot editing fallback for row/column arrangements.

- [ ] **Step 6: Use video-wall language in the Canvas library**

In `LayoutsTab`, label the Canvas list "Video walls" and the create action "New video wall". Continue creating `kind: 'canvas'` layouts through `createLayout`; preserve saved names and existing deployment buttons.

- [ ] **Step 7: Run Canvas editor tests**

Run: `pnpm exec vitest run tests/canvas-grid-editor.test.tsx tests/canvas-arrangement.test.ts tests/canvas-admin-console.test.ts tests/canvas-grid-cells.test.ts`

Expected: presets, custom row/column dimensions, sparse cells, frame assignment, keyboard movement, and existing deploy/readiness interactions pass.

- [ ] **Step 8: Commit the visual arranger**

```bash
git add components/editor/canvas-admin/canvas-grid-editor.tsx components/editor/canvas-admin/arrangement-editor.tsx components/editor/canvas-admin/layouts-tab.tsx tests/canvas-grid-editor.test.tsx tests/canvas-arrangement.test.ts
git commit -m "Add a visual video wall arranger" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 5: Preview a live canvas slot in the selected-frame preview tab

**Files:**
- Modify: `components/editor/workspace/frame-preview.tsx`
- Modify: `components/editor/console-frame-workspace.tsx`
- Reuse: `hooks/use-canvas-output.ts`
- Reuse: `components/frame/canvas/canvas-output-preview.tsx`
- Test: `tests/frame-workspace-preview.test.tsx`

- [ ] **Step 1: Add failing active-wall preview tests**

Mock `useCanvasOutput` to return an active model for the selected frame and assert `CanvasOutputPreview` receives that frame ID. Assert a local/scheduled output uses `FramePreview`, and a failed Canvas-state request shows a visible stale/error state.

- [ ] **Step 2: Run the test and verify it fails**

Run: `pnpm exec vitest run tests/frame-workspace-preview.test.tsx`

Expected: FAIL because the workspace preview currently renders the local layout during a wall takeover.

- [ ] **Step 3: Reuse the production Canvas output path**

Call `useCanvasOutput(selected.id, selected.output?.mode === 'canvas' || selected.output?.mode === 'identify')`. When its model is live, render:

```tsx
{canvasOutput.model ? (
  <CanvasOutputPreview
    model={canvasOutput.model}
    clock={canvasOutput.clock}
    syncedNow={canvasOutput.syncedNow}
    night={night}
    frameId={selected.id}
  />
) : (
  <CanvasOutputUnavailable
    state={canvasOutput.loading ? 'loading' : canvasOutput.error ? 'error' : 'idle'}
  />
)}
```

Create `CanvasOutputUnavailable` in `components/editor/workspace/frame-preview.tsx` with visible loading, error, and idle copy. Keep the local frame-layout renderer for local/scheduled output. Show the Canvas name, slot marker, selected frame resolution, and freshness state; do not render layout editing controls in either path.

- [ ] **Step 4: Verify selected-slot rendering**

Run: `pnpm exec vitest run tests/frame-workspace-preview.test.tsx tests/canvas-output-preview.test.tsx tests/canvas-display.test.ts tests/canvas-frame-sync.test.tsx`

Expected: the selected screen shows its own deployment slot, uses the existing synchronized clock, and does not send device reports.

- [ ] **Step 5: Commit live slot previews**

```bash
git add components/editor/workspace/frame-preview.tsx components/editor/console-frame-workspace.tsx tests/frame-workspace-preview.test.tsx
git commit -m "Preview active video wall slots per frame" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 6: Prove mixed-member deployment and 8×8 performance

**Files:**
- Test: `tests/virtual-frame-deploy.test.ts`
- Test: `tests/canvas-grid-cells.test.ts`
- Test: `tests/canvas-grid-performance.test.ts`
- Verify: `components/editor/canvas-admin/arrangement-editor.tsx`, `components/editor/workspace/frame-preview.tsx`

- [ ] **Step 1: Run the mixed-member deployment regression**

Run: `pnpm exec vitest run tests/virtual-frame-deploy.test.ts tests/canvas-composition-deploy.test.ts tests/canvas-grid-cells.test.ts`

Expected: a mixed physical and recently-present virtual 2×4 deployment succeeds; a virtual frame with no recent presence, duplicate frame, active ownership conflict, or incompatible physical device is rejected with its existing explicit reason.

- [ ] **Step 2: Measure the 8×8 grid calculation**

Create `tests/canvas-grid-performance.test.ts` with a 64-slot fixture at `gridRows: 8` and `gridColumns: 8`. After one warm-up, time 11 calls to `resolveGeometry`, report each time, and assert the median is under 100 ms. Also verify all 64 slot positions and the 8×8 extents. Keep the measurement in test output or task evidence; do not add a generated benchmark artifact to the repository.

```ts
const timings: number[] = []
for (let index = 0; index < 12; index++) {
  const start = performance.now()
  const geometry = resolveGeometry(config)
  const elapsed = performance.now() - start
  expect(geometry.slots).toHaveLength(64)
  if (index > 0) timings.push(elapsed)
}
const sorted = [...timings].sort((a, b) => a - b)
const median = sorted[Math.floor(sorted.length / 2)]
console.info(`8x8 grid geometry median: ${median.toFixed(1)} ms`)
expect(median).toBeLessThan(100)
```

- [ ] **Step 3: Run the full relevant test set and type-check**

Run: `pnpm exec tsc --noEmit && pnpm exec vitest run tests/canvas-grid-cells.test.ts lib/canvas/__tests__/schema.test.ts tests/canvas-arrangement-operations.test.ts tests/canvas-grid-editor.test.tsx tests/canvas-arrangement.test.ts tests/canvas-library-frames.test.ts tests/virtual-frame-deploy.test.ts tests/frame-workspace-preview.test.tsx tests/canvas-output-preview.test.tsx tests/canvas-grid-performance.test.ts`

Expected: TypeScript exits 0 and all selected tests pass.

- [ ] **Step 4: Build and exercise the browser flow**

Run: `pnpm build`. Then open Canvas management and create a mixed 2×4 wall, move and swap frames with pointer and keyboard input, save it, run Identify, deploy, and release. Open a selected member's Preview and verify it shows only that member's slot at the correct orientation.

Expected: build succeeds, the 2×4 deployment uses existing synchronized playback, and a member preview matches its assigned slot.

- [ ] **Step 5: Commit final validation changes**

```bash
git add tests/canvas-grid-cells.test.ts tests/virtual-frame-deploy.test.ts
git commit -m "Verify custom wall limits and mixed deployment" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Execution notes

Read the installed Next.js 16 guides under `node_modules/next/dist/docs/` before changing app routing or client/server boundaries. Preserve existing Canvas schema checks and deployment eligibility; change those services only for the new persisted row extent. The initial supported wall is bounded at 64 slots and 16 rows/columns. Do not raise that ceiling without measured load evidence and a device-capability check.
