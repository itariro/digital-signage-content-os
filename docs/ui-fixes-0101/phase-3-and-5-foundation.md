# Phase 3 and 5 foundations:

Here is the first actual implementation, with changes against the repository's current structure—not a proposal or pseudocode.
I'm starting with the two areas where the existing code gives us reliable integration points: **the shared frame card and administration hand-off**, followed by the **64-slot canvas geometry changes**. I won't claim these have been tested in your checkout; I don't have a local working copy of the repository.

# **Phase 3 — Shared frame card and administration hand-off**

The existing `FrameAdminPanel` already accepts a selected frame indirectly through `FrameAdminDashboard`. The missing piece is allowing a workspace card to open the panel with its frame selected.

## **1. Update&#x20;**`components/editor/frame-admin-panel.tsx`

Replace the existing `FrameAdminPanel` function declaration and its initial state with:

```typescript
export function FrameAdminPanel({
  local = false,
  initialSelectedId = null,
}: {
  local?: boolean
  initialSelectedId?: string | null
}) {
  const [view, setView] = useState<FrameAdminView>('dashboard')
  const [selectedFrameId, setSelectedFrameId] = useState<string | null>(
    initialSelectedId,
  )

  if (local) {
    return (
      <div className="@container flex h-full min-h-0 flex-col bg-background text-foreground">
        <FrameAdminDashboard mode="local" />
      </div>
    )
  }

  if (view === 'dashboard') {
    return (
      <FrameAdminDashboard
        selectedId={selectedFrameId}
        onSelectFrame={setSelectedFrameId}
        onOpenView={setView}
      />
    )
  }

  const meta = SUB_VIEWS[view]

  return (
    <div className="@container flex h-full min-h-0 flex-col bg-background text-foreground">
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="flex flex-col gap-4 p-4 lg:p-5">
          <header className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 shrink-0 gap-1 px-2 text-xs"
                onClick={() => setView('dashboard')}
              >
                <ArrowLeft className="size-3.5" aria-hidden />
                Back to fleet
              </Button>
              <div className="min-w-0">
                <h2 className="truncate text-lg font-semibold tracking-tight text-foreground">
                  {meta.title}
                </h2>
                <p className="mt-1 font-mono text-[11px] leading-snug text-muted-foreground">
                  {meta.description}
                </p>
              </div>
            </div>
          </header>
          {view === 'frames' && <FramesTab />}
          {view === 'conflicts' && <ConflictsTab />}
          {view === 'audit' && <AuditTab />}
        </div>
      </div>
    </div>
  )
}
```

This retains the existing administration views and adds a way to initialise the selected device.

## **2. Add&#x20;**`components/editor/frame-card.tsx`

This is the reusable card component. It is deliberately independent of the workspace so the picker, workspace and wall arranger can share it.

```typescript
'use client'

import { Monitor, MonitorPlay, ExternalLink } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { Frame } from './frame-switcher'

export type FrameCardSize = 'S' | 'M' | 'L'

export type FrameCardProps = {
  frame: Frame
  size?: FrameCardSize
  selected?: boolean
  wall?: {
    name: string
    row: number
    col: number
  } | null
  onSelect?: (id: string) => void
  onViewDetails?: (id: string) => void
  showDetailsButton?: boolean
}

export function FrameCard({
  frame,
  size = 'M',
  selected = false,
  wall = null,
  onSelect,
  onViewDetails,
  showDetailsButton = false,
}: FrameCardProps) {
  const output = frame.output
  const isLocal = output?.mode === 'local'
  const isCanvas = output?.mode === 'canvas' || output?.mode === 'identify'

  const status = isLocal
    ? 'Local'
    : isCanvas
      ? 'On wall'
      : 'Available'

  const sizeClasses: Record<FrameCardSize, string> = {
    S: 'p-2',
    M: 'p-3',
    L: 'p-4',
  }

  const previewClasses: Record<FrameCardSize, string> = {
    S: 'max-w-20',
    M: 'max-w-28',
    L: 'max-w-36',
  }

  return (
    <article
      className={[
        'group min-w-0 rounded-lg border bg-card transition-colors',
        sizeClasses[size],
        selected
          ? 'border-primary ring-2 ring-primary'
          : 'border-border hover:border-muted-foreground/50',
        onSelect ? 'cursor-pointer' : '',
      ].join(' ')}
    >
      <button
        type="button"
        onClick={() => onSelect?.(frame.id)}
        aria-pressed={selected}
        aria-label={`Select ${frame.name}`}
        className="block w-full min-w-0 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div className="flex items-start gap-3">
          <div
            className={[
              'flex aspect-[9/16] w-full shrink-0 items-center justify-center',
              'overflow-hidden rounded-md border border-border bg-muted',
              previewClasses[size],
              !frame.output ? 'border-dashed' : '',
            ].join(' ')}
          >
            {frame.output ? (
              <div className="flex flex-col items-center gap-1 text-muted-foreground">
                <MonitorPlay className="size-5" aria-hidden />
                <span className="text-[9px] font-medium">Preview</span>
              </div>
            ) : (
              <Monitor className="size-5 text-muted-foreground" aria-hidden />
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="truncate text-sm font-semibold">
                {frame.name}
              </span>
              {selected && (
                <Badge variant="default" className="text-[10px]">
                  Selected
                </Badge>
              )}
            </div>

            <p className="mt-1 truncate font-mono text-[10px] text-muted-foreground">
              {frame.id}
            </p>

            <p className="mt-2 text-xs text-muted-foreground">
              {frame.resolutionWidth} × {frame.resolutionHeight}
            </p>

            <div className="mt-2 flex flex-wrap gap-1">
              <Badge variant="secondary" className="text-[10px]">
                {status}
              </Badge>

              {frame.layoutName && (
                <Badge variant="outline" className="max-w-full truncate text-[10px]">
                  {frame.layoutName}
                </Badge>
              )}
            </div>

            {wall && (
              <p className="mt-2 text-[10px] text-muted-foreground">
                {wall.name} · R{wall.row} C{wall.col}
              </p>
            )}

            {output && (
              <p className="mt-2 line-clamp-2 text-[10px] text-muted-foreground">
                {output.mode === 'canvas'
                  ? 'Canvas deployment active'
                  : output.mode === 'identify'
                    ? 'Identify mode active'
                    : output.mode === 'local'
                      ? 'Using local layout'
                      : 'Display output'}
              </p>
            )}
          </div>
        </div>
      </button>

      {showDetailsButton && onViewDetails && (
        <div className="mt-3 flex justify-end border-t border-border pt-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-10 gap-1.5 text-xs"
            onClick={() => onViewDetails(frame.id)}
          >
            View details
            <ExternalLink className="size-3.5" aria-hidden />
          </Button>
        </div>
      )}
    </article>
  )
}
```

The thumbnail is intentionally labelled **Preview**: the current application does not provide device screenshots, and the design spec explicitly says not to imply that these are live screenshots.

## **3. Add&#x20;**`components/editor/console-frame-workspace.tsx`

This provides the S/M/L workspace, selection, search and details hand-off. It uses the existing `/api/frames` fetcher and frame model.

```typescript
'use client'

import { useMemo, useState } from 'react'
import useSWR from 'swr'
import { Search, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { FrameCard, type FrameCardSize } from './frame-card'
import { fetchFrames, type Frame } from './frame-switcher'
import { FrameAdminPanel } from './frame-admin-panel'

type Filter = 'all' | 'walls' | 'available'

export function ConsoleFrameWorkspace() {
  const { data, error, isLoading, mutate } = useSWR<Frame[]>(
    '/api/frames',
    fetchFrames,
    {
      revalidateOnFocus: true,
      refreshInterval: 30_000,
    },
  )

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detailsId, setDetailsId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [size, setSize] = useState<FrameCardSize>('M')
  const [filter, setFilter] = useState<Filter>('all')

  const frames = data ?? []

  const selectedFrame = frames.find((frame) => frame.id === selectedId) ?? null

  const visibleFrames = useMemo(() => {
    const search = query.trim().toLowerCase()

    return frames.filter((frame) => {
      const matchesSearch =
        !search ||
        frame.name.toLowerCase().includes(search) ||
        frame.id.toLowerCase().includes(search) ||
        (frame.layoutName ?? '').toLowerCase().includes(search)

      const matchesFilter =
        filter === 'all' ||
        (filter === 'walls' &&
          (frame.output?.mode === 'canvas' ||
            frame.output?.mode === 'identify')) ||
        (filter === 'available' &&
          frame.output?.mode !== 'canvas' &&
          frame.output?.mode !== 'identify')

      return matchesSearch && matchesFilter
    })
  }, [frames, query, filter])

  if (isLoading) {
    return (
      <div className="flex min-h-64 items-center justify-center text-sm text-muted-foreground">
        Loading frames…
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex min-h-64 flex-col items-center justify-center gap-3">
        <p className="text-sm text-destructive">
          Could not load the frame directory.
        </p>
        <Button variant="outline" onClick={() => void mutate()}>
          <RefreshCw className="mr-2 size-4" />
          Retry
        </Button>
      </div>
    )
  }

  if (frames.length === 0) {
    return (
      <div className="flex min-h-64 flex-col items-center justify-center gap-2 text-center">
        <p className="text-sm font-semibold">No frames found</p>
        <p className="text-xs text-muted-foreground">
          Create or enrol a frame to get started.
        </p>
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
        <div>
          <h2 className="text-base font-semibold">Frame workspace</h2>
          <p className="text-xs text-muted-foreground">
            {frames.length} frames · {visibleFrames.length} shown
          </p>
        </div>

        <div className="flex items-center gap-2">
          {(['S', 'M', 'L'] as const).map((value) => (
            <Button
              key={value}
              type="button"
              size="sm"
              variant={size === value ? 'default' : 'outline'}
              aria-pressed={size === value}
              onClick={() => setSize(value)}
            >
              {value}
            </Button>
          ))}
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
        <div className="relative min-w-48 flex-1">
          <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search frames…"
            aria-label="Search frames"
            className="pl-8"
          />
        </div>

        <div className="flex gap-1">
          {([
            ['all', 'All'],
            ['walls', 'Walls'],
            ['available', 'Available'],
          ] as const).map(([value, label]) => (
            <Button
              key={value}
              type="button"
              size="sm"
              variant={filter === value ? 'default' : 'outline'}
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-4 sm:grid-cols-2 xl:grid-cols-3">
        {visibleFrames.map((frame) => (
          <FrameCard
            key={frame.id}
            frame={frame}
            size={size}
            selected={selectedId === frame.id}
            showDetailsButton
            onSelect={setSelectedId}
            onViewDetails={setDetailsId}
          />
        ))}
      </div>

      {visibleFrames.length === 0 && (
        <p className="p-8 text-center text-sm text-muted-foreground">
          No frames match those filters.
        </p>
      )}

      {selectedFrame && (
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border p-3">
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">Selected frame</p>
            <p className="truncate text-sm font-semibold">
              {selectedFrame.name}
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => setDetailsId(selectedFrame.id)}
          >
            View details
          </Button>
        </footer>
      )}

      {detailsId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-6">
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Frame administration details"
            className="flex h-full max-h-[900px] w-full max-w-6xl flex-col overflow-hidden rounded-lg border border-border bg-background"
          >
            <header className="flex items-center justify-between border-b border-border p-3">
              <div>
                <h3 className="text-sm font-semibold">Frame administration</h3>
                <p className="font-mono text-xs text-muted-foreground">
                  {detailsId}
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDetailsId(null)}
              >
                Back to workspace
              </Button>
            </header>
            <div className="min-h-0 flex-1">
              <FrameAdminPanel initialSelectedId={detailsId} />
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
```

**Integration:** this is a standalone workspace component; mount it in the console's existing central content area. It does not replace the single-frame editor or modify the scheduler. The current `/api/frames` response does not yet expose the complete unified physical/virtual/pending directory described in the spec, so the filters here are intentionally limited to the information the current API can substantiate.

# **Phase 5 — Canvas capacity and irregular wall geometry**

This is the backend foundation for 64-slot walls. It preserves existing row and column layouts and preserves the existing array-order behaviour for grid layouts without explicit cell coordinates.

## **1. Update&#x20;**`lib/types.ts`

Add `cell` to `CanvasSlot`:

```typescript
export type CanvasSlot = {
  id: string
  frameId: string | null
  label?: string
  offset: { x: number; y: number }
  scale: number
  rotation?: 0 | 90 | 180 | 270

  // Optional explicit grid position. Older saved canvases remain valid.
  cell?: {
    row: number
    col: number
  }
}
```

## **2. Update&#x20;**`lib/canvas/schema.ts`

Replace the existing slot schema with:

```typescript
export const canvasSlotSchema = z.object({
  id: z.string().min(1).max(40),
  frameId: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/).nullable(),
  label: z.string().max(40).optional(),
  offset: z.object({
    x: z.number().min(-8000).max(8000),
    y: z.number().min(-8000).max(8000),
  }),
  scale: z.number().min(0.25).max(4).default(1),
  rotation: z.union([
    z.literal(0),
    z.literal(90),
    z.literal(180),
    z.literal(270),
  ]).optional(),
  cell: z.object({
    row: z.number().int().min(0).max(15),
    col: z.number().int().min(0).max(15),
  }).optional(),
})
```

Then change the existing canvas configuration limits:

```typescript
export const canvasConfigSchema = z
  .object({
    arrangement: z.enum(['row', 'column', 'grid']),
    gridColumns: z.number().int().min(1).max(16).optional(),
    gap: z.number().min(0).max(600).default(0),
    align: z.enum(['start', 'center', 'end']).default('center'),
    slots: z.array(canvasSlotSchema).min(1).max(64),
    background: hex.default('#000000'),

    // Keep the remaining existing fields unchanged.
```

Finally, add the following `.superRefine()` to the configuration schema before its existing closing validation chain:

```typescript
  .superRefine((config, ctx) => {
    const slotIds = new Set<string>()
    const frameIds = new Set<string>()
    const cells = new Set<string>()

    for (const [index, slot] of config.slots.entries()) {
      if (slotIds.has(slot.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['slots', index, 'id'],
          message: `Duplicate slot ID: ${slot.id}`,
        })
      }
      slotIds.add(slot.id)

      if (slot.frameId) {
        if (frameIds.has(slot.frameId)) {
          ctx.addIssue({
            code: 'custom',
            path: ['slots', index, 'frameId'],
            message: `Frame ${slot.frameId} is assigned more than once`,
          })
        }
        frameIds.add(slot.frameId)
      }

      if (slot.cell) {
        const key = `${slot.cell.row}:${slot.cell.col}`

        if (cells.has(key)) {
          ctx.addIssue({
            code: 'custom',
            path: ['slots', index, 'cell'],
            message: `Grid cell ${key} is assigned more than once`,
          })
        }

        cells.add(key)

        if (
          config.gridColumns !== undefined &&
          slot.cell.col >= config.gridColumns
        ) {
          ctx.addIssue({
            code: 'custom',
            path: ['slots', index, 'cell', 'col'],
            message: 'Grid cell column exceeds gridColumns',
          })
        }
      }
    }
  })
```

If the existing schema already has a `.superRefine()` for duplicate slot/frame IDs, merge these checks into it rather than registering duplicate validation.

## **3. Update&#x20;**`lib/canvas/geometry.ts`

Add this helper above `resolveGeometry`:

```typescript
type GridCell = {
  row: number
  col: number
}

function resolveGridCells(
  config: CanvasConfig,
  count: number,
): GridCell[] {
  const columns = Math.min(
    16,
    Math.max(
      1,
      config.gridColumns ??
        Math.ceil(Math.sqrt(count)),
    ),
  )

  const occupied = new Set<string>()
  const result: (GridCell | undefined)[] = new Array(count)

  // Reserve explicitly assigned cells first. This ensures automatic
  // placement never steals a cell assigned later in the array.
  config.slots.forEach((slot, index) => {
    if (!slot.cell) return

    result[index] = slot.cell
    occupied.add(`${slot.cell.row}:${slot.cell.col}`)
  })

  // Fill unspecified cells in row-major order.
  let cursor = 0

  for (let index = 0; index < count; index++) {
    if (result[index]) continue

    let cell: GridCell

    do {
      cell = {
        row: Math.floor(cursor / columns),
        col: cursor % columns,
      }
      cursor++
    } while (occupied.has(`${cell.row}:${cell.col}`))

    result[index] = cell
    occupied.add(`${cell.row}:${cell.col}`)
  }

  return result as GridCell[]
}
```

Then replace the existing `else` branch inside `resolveGeometry` with:

```typescript
  } else {
    const cells = resolveGridCells(config, sizes.length)

    const columns = Math.min(
      16,
      Math.max(
        1,
        config.gridColumns ??
          Math.ceil(Math.sqrt(config.slots.length)),
      ),
    )

    const rows = Math.max(
      1,
      ...cells.map((cell) => cell.row + 1),
    )

    const cellW = Math.max(...sizes.map((size) => size.w))
    const cellH = Math.max(...sizes.map((size) => size.h))

    sizes.forEach((size, index) => {
      const cell = cells[index]

      const cellX = cell.col * (cellW + gap)
      const cellY = cell.row * (cellH + gap)

      raw.push({
        x: cellX + crossOffset(config.align, cellW, size.w),
        y: cellY + crossOffset(config.align, cellH, size.h),
        w: size.w,
        h: size.h,
      })
    })
  }
```

The unused `columns`/`rows` calculations can be removed if your linter flags them; the essential calculation is the `cells` array and the `cellX`/`cellY` positioning. The minimal clean version of that branch is:

```typescript
  } else {
    const cells = resolveGridCells(config, sizes.length)
    const cellW = Math.max(...sizes.map((size) => size.w))
    const cellH = Math.max(...sizes.map((size) => size.h))

    sizes.forEach((size, index) => {
      const cell = cells[index]

      raw.push({
        x: cell.col * (cellW + gap) +
          crossOffset(config.align, cellW, size.w),
        y: cell.row * (cellH + gap) +
          crossOffset(config.align, cellH, size.h),
        w: size.w,
        h: size.h,
      })
    })
  }
```

## **4. Update the Identify schema limits**

In `lib/canvas/schema.ts`, change the existing `CanvasIdentify` validation limits from 16 to 64:

```typescript
export const canvasIdentifySchema = z.object({
  until: z.number(),
  canvasName: z.string().max(80),
  frameId: z.string().max(64),
  label: z.string().max(40).nullable(),
  marker: z.number().int().min(1).max(64),
  count: z.number().int().min(1).max(64),
})
```

Keep any additional fields or existing naming in your actual schema unchanged; the key change is the marker/count limit.

## **5. Update the arranger's column control**

In `components/editor/canvas-admin/arrangement-editor.tsx`, change:

```typescript
max={8}
```

to:

```typescript
max={16}
```

for the existing `Grid columns` slider.

The existing frame count display can remain as-is; it already uses `config.slots.length`.

# **Tests to add**

Create `tests/canvas-grid-cells.test.ts`:

```typescript
import { describe, expect, it } from 'vitest'
import { resolveGeometry } from '@/lib/canvas/geometry'
import type { CanvasConfig } from '@/lib/types'

function makeConfig(
  slots: CanvasConfig['slots'],
  gridColumns = 4,
): CanvasConfig {
  return {
    arrangement: 'grid',
    gridColumns,
    gap: 0,
    align: 'start',
    slots,
    background: '#000000',
    markers: 'identify',
    notifications: 'suppress',
    nightMode: 'inherit',
    maxFps: 30,
  }
}

function slot(
  id: string,
  cell?: { row: number; col: number },
): CanvasConfig['slots'][number] {
  return {
    id,
    frameId: `frame-${id}`,
    offset: { x: 0, y: 0 },
    scale: 1,
    ...(cell ? { cell } : {}),
  }
}

describe('canvas explicit grid cells', () => {
  it('preserves normal row-major placement for legacy slots', () => {
    const geometry = resolveGeometry(makeConfig([
      slot('a'),
      slot('b'),
      slot('c'),
      slot('d'),
    ], 2))

    expect(geometry.slots.map((entry) => [entry.x, entry.y])).toEqual([
      [0, 0],
      [1080, 0],
      [0, 1920],
      [1080, 1920],
    ])
  })

  it('supports irregular layouts with empty cells', () => {
    const geometry = resolveGeometry(makeConfig([
      slot('a', { row: 0, col: 0 }),
      slot('b', { row: 0, col: 2 }),
      slot('c', { row: 1, col: 2 }),
    ], 3))

    expect(geometry.slots.map((entry) => [entry.x, entry.y])).toEqual([
      [0, 0],
      [2160, 0],
      [2160, 1920],
    ])

    expect(geometry.width).toBe(3240)
    expect(geometry.height).toBe(3840)
  })

  it('fills unassigned cells without overwriting explicit cells', () => {
    const geometry = resolveGeometry(makeConfig([
      slot('a'),
      slot('b', { row: 0, col: 2 }),
      slot('c'),
    ], 3))

    expect(geometry.slots.map((entry) => [entry.x, entry.y])).toEqual([
      [0, 0],
      [2160, 0],
      [1080, 0],
    ])
  })

  it('supports 64 slots and 16 columns', () => {
    const slots = Array.from({ length: 64 }, (_, index) =>
      slot(`frame-${index}`, {
        row: Math.floor(index / 16),
        col: index % 16,
      }),
    )

    const geometry = resolveGeometry(makeConfig(slots, 16))

    expect(geometry.slots).toHaveLength(64)
    expect(geometry.width).toBe(16 * 1080)
    expect(geometry.height).toBe(4 * 1920)
  })
})
```

Run:

```bash
pnpm test -- tests/canvas-grid-cells.test.ts
pnpm exec tsc --noEmit
```

## **What is still required before Phase 5 can be called complete**

The geometry patch is not the whole virtual-member feature. These are the remaining integration changes, and I don't want to disguise them as finished:

- Update deployment and release validation in `lib/canvas/service.ts` to distinguish enrolled physical members from verified virtual displays.
- Persist a durable heartbeat for virtual display URLs; don't use the process-memory reporter as eligibility evidence.
- Authenticate display reads and writes before allowing virtual frame URLs to expose frame content.
- Ensure the `/api/canvas/state` endpoint returns only the requesting frame's state.
- Mark virtual sync quality as **Unverified** until a real report is received.
- Add a device-version capability check before deploying larger walls to older kiosks.

The current service explicitly rejects non-enrolled frame IDs, so simply raising the schema limits would not make virtual frames deployable.

**I have provided actual code for the reusable card, workspace, administration hand-off, and the 64-slot/irregular-grid geometry foundation.** The next code deliverable should be the authenticated virtual-display heartbeat and deployment eligibility changes—not another planning summary.