# Local Frame Output Preview and Self Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the frame's own management UI show enrollment, the actual canvas or local output, and a reusable single-frame health dashboard backed by local telemetry and local actions.

**Architecture:** Add a pure output summary service and local enrollment metadata, then expose them through `GET /api/frames` while reusing `/api/canvas/state`. Render canvas previews with the existing display renderer and `CanvasStage` fitted to a measured viewport. Add frame-local `/api/admin/frame/*` endpoints backed by the local telemetry collector, sync queue, canvas state, and the existing SQLite command table, then add a local mode to the PR #78 dashboard components and a "This frame" editor rail entry.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript strict, SWR, Drizzle ORM (SQLite and Postgres), Vitest, Testing Library.

---

## File Map

Create:
- `lib/frame-output.ts`: output summary types and pure effective-output summarizer.
- `lib/frame-enrollment.ts`: local frame enrollment summary from env and sync state.
- `hooks/use-canvas-output.ts`: client polling hook for local canvas state, clock, model, and deadlines.
- `components/frame/canvas/canvas-output-preview.tsx`: measured viewport wrapper around `CanvasStage` with no display reports.
- `components/editor/frame-output-status.tsx`: enrollment and current-output status strip for the local portal.
- `lib/local-frame/id.ts`: local frame instance id helper.
- `lib/local-frame/http.ts`: local-frame route guard.
- `lib/local-frame/service.ts`: local fleet summary and local dashboard data builder.
- `lib/local-frame/commands.ts`: local command queue, execution, and cancellation helpers.
- `app/api/admin/frame/fleet/route.ts`: local fleet summary endpoint.
- `app/api/admin/frame/status/route.ts`: local dashboard status endpoint.
- `app/api/admin/frame/actions/route.ts`: local command list and dispatch endpoint.
- `app/api/admin/frame/actions/[commandId]/cancel/route.ts`: local pending command cancellation endpoint.
- Tests listed per task.

Modify:
- `app/api/frames/route.ts`: add `output` and local `enrollment` fields.
- `components/frame/canvas/canvas-stage.tsx`: optional `viewport` prop.
- `components/editor/preview-overlay.tsx`: optional canvas preview mode and title.
- `components/editor/frame-switcher.tsx`: enrollment and output lines, local polling.
- `components/editor/frame-admin/use-fleet.ts`: configurable fleet endpoint.
- `components/editor/frame-admin/frame-admin-dashboard.tsx`: local mode.
- `components/editor/frame-admin/frame-fleet-sidebar.tsx`: local "This frame" mode.
- `components/editor/frame-admin/dashboard-tab.tsx`: local endpoints, wording, and conflict action handling.
- `components/editor/frame-admin/frame-dashboard-header.tsx`: "This frame" title in local mode.
- `components/editor/frame-admin-panel.tsx`: `local` prop.
- `components/editor/editor.tsx`: local canvas output integration and "This frame" rail entry.
- Existing shell/admin tests that assert the old rail condition and title.
- `README.md`, `docs/operations.md`, `docs/kiosk-cli.md`.

---

### Task 0: Capture baseline repro

**Files:**
- Create: `docs/evidence/local-frame-output-preview/before-portal.png`
- Create: `docs/evidence/local-frame-output-preview/before-display.png`
- Create: `docs/evidence/local-frame-output-preview/before-dashboard-missing.png`

- [ ] **Step 1: Start a local SQLite instance with a seeded live canvas**

Run in the worktree with the current spec-only commit:

```bash
mkdir -p /tmp/dscos-local-preview-data
FRAME_DB_PATH=/tmp/dscos-local-preview-data/frame.db \
FRAME_DATA_DIR=/tmp/dscos-local-preview-data \
INSTANCE_ID=local-1 \
SYNC_ENDPOINT=https://console.example.test \
SYNC_TOKEN=test-token \
KIOSK_MGMT_PORT=8808 \
PORT=3100 \
pnpm dev
```

Before opening the browser, seed the local home document and a live canvas in a second terminal:

```bash
cat > .tmp-seed-local-preview.ts <<'EOF'
import { runMigrations } from './lib/db/migrate'
import { readStore, mutateStore } from './lib/store'
import { putCanvasState } from './lib/canvas/state-store'
import { emptySyncTestScene } from './lib/canvas/defaults'
import { defaultSlideshow } from './lib/albums'

await runMigrations()
const store = await readStore('home')
const album = {
  id: 'preview-album',
  name: 'Preview Show',
  theme: 'canvas',
  items: [],
  scenes: [emptySyncTestScene('preview-scene')],
  slideshow: defaultSlideshow('canvas'),
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
}
await mutateStore((current) => ({
  ...current,
  layouts: current.layouts.slice(0, 1).map((layout) => ({
    ...layout,
    name: 'Local Layout',
    settings: { ...layout.settings, albumId: null },
  })),
  albums: [...current.albums, album],
  activeId: current.layouts[0]?.id ?? null,
}), 'home')
const layout = (await readStore('home'))!.layouts[0]
await putCanvasState('local-1', {
  v: 1,
  active: {
    canvasId: 'preview-wall',
    name: 'Preview Wall',
    revision: 1,
    effectiveAt: Date.now() - 60_000,
    releaseAt: null,
    slotId: 'slot-1',
    config: {
      arrangement: 'row',
      gap: 0,
      align: 'center',
      slots: [{ id: 'slot-1', frameId: 'local-1', offset: { x: 0, y: 0 }, scale: 1 }],
      background: '#101820',
      markers: 'identify',
      notifications: 'suppress',
      nightMode: 'inherit',
      maxFps: 30,
      bezelMode: 'show',
      unitMode: 'pixels',
    },
    album: {
      id: album.id,
      name: album.name,
      scenes: album.scenes,
      order: 'sequence',
      crossfadeMs: 400,
    },
    frameSizes: [{ id: 'local-1', screenWidthMm: null, screenHeightMm: null }],
  },
  pending: null,
  identify: null,
})
console.log('seeded local-1 with Preview Wall for layout', layout?.name)
EOF
FRAME_DB_PATH=/tmp/dscos-local-preview-data/frame.db \
FRAME_DATA_DIR=/tmp/dscos-local-preview-data \
INSTANCE_ID=local-1 \
SYNC_ENDPOINT=https://console.example.test \
SYNC_TOKEN=test-token \
pnpm exec tsx .tmp-seed-local-preview.ts
rm .tmp-seed-local-preview.ts
```

Expected: `seeded local-1 with Preview Wall for layout Local Layout`.

- [ ] **Step 2: Capture the three baseline screenshots**

Open and capture with the browser tooling available in the environment:

- `http://localhost:3100/frame/home` for the live canvas display.
- `http://localhost:8808/` for the frame management portal, using the local admin password bypass in development.
- `http://localhost:8808/` with the frame directory popover open, and check that no "This frame" rail entry exists.

Save them as:

```text
docs/evidence/local-frame-output-preview/before-display.png
docs/evidence/local-frame-output-preview/before-portal.png
docs/evidence/local-frame-output-preview/before-dashboard-missing.png
```

Expected: the display shows `Preview Wall` or its sync-test scene, while the portal editor and preview show `Local Layout` and no enrollment. No "This frame" dashboard entry is present. Keep the server running or stop it before starting code changes.

- [ ] **Step 3: Commit baseline evidence**

```bash
git add docs/evidence/local-frame-output-preview
git commit -m "docs: capture local frame preview baseline"
```

---

### Task 1: Output summary service

**Files:**
- Create: `lib/frame-output.ts`
- Test: `tests/frame-output.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/frame-output.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { summarizeFrameOutput } from '@/lib/frame-output'
import { defaultSlideshow } from '@/lib/albums'
import type { CanvasDeployment, CanvasState, FrameStore } from '@/lib/types'

const album = {
  id: 'album-1',
  name: 'Wall Album',
  theme: 'canvas' as const,
  items: [],
  scenes: [],
  slideshow: defaultSlideshow('canvas'),
  createdAt: '2026-12-29T00:00:00.000Z',
  updatedAt: '2026-12-29T00:00:00.000Z',
}

const localAlbum = {
  id: 'local-album',
  name: 'Local Album',
  theme: 'photos' as const,
  items: [],
  slideshow: defaultSlideshow('photos'),
  createdAt: '2026-12-29T00:00:00.000Z',
  updatedAt: '2026-12-29T00:00:00.000Z',
}

function store(): FrameStore {
  return {
    activeId: 'layout-1',
    layouts: [{
      id: 'layout-1',
      name: 'Local Layout',
      createdAt: '2026-12-29T00:00:00.000Z',
      updatedAt: '2026-12-29T00:00:00.000Z',
      widgets: [],
      settings: {
        resolution: '1080x1920',
        background: '',
        dim: 0,
        locationName: '',
        lat: 0,
        lon: 0,
        units: 'metric',
        snap: true,
        gridSize: 20,
        albumId: 'local-album',
      },
    }],
    albums: [localAlbum, album],
    presets: [],
    customFonts: [],
    schedule: { enabled: false, rules: [], night: { enabled: false, start: '22:00', end: '06:00', brightness: 50, warmth: 0, hideSeconds: false } },
    experiences: { enabled: false, rules: [], settings: { schoolHolidays: [] } },
  }
}

function deployment(overrides: Partial<CanvasDeployment> = {}): CanvasDeployment {
  return {
    canvasId: 'canvas-1',
    name: 'Preview Wall',
    revision: 3,
    effectiveAt: 1_000,
    releaseAt: null,
    slotId: 'slot-2',
    config: {
      arrangement: 'row',
      gap: 0,
      align: 'center',
      slots: [
        { id: 'slot-1', frameId: 'frame-a', offset: { x: 0, y: 0 }, scale: 1 },
        { id: 'slot-2', frameId: 'frame-b', offset: { x: 0, y: 0 }, scale: 1 },
      ],
      background: '#000000',
      markers: 'identify',
      notifications: 'suppress',
      nightMode: 'inherit',
      maxFps: 30,
      bezelMode: 'show',
      unitMode: 'pixels',
    },
    album: { id: 'album-1', name: 'Wall Album', scenes: [], order: 'sequence', crossfadeMs: 400 },
    ...overrides,
  }
}

function state(overrides: Partial<CanvasState> = {}): CanvasState {
  return { v: 1, active: null, pending: null, identify: null, ...overrides }
}

describe('summarizeFrameOutput', () => {
  it('returns local layout and album when there is no canvas activity', () => {
    expect(summarizeFrameOutput(store(), null, 2_000)).toMatchObject({
      mode: 'local',
      layoutId: 'layout-1',
      layoutName: 'Local Layout',
      albumName: 'Local Album',
      canvasId: null,
      canvasName: null,
    })
  })

  it('reports a live canvas takeover with slot marker and album', () => {
    expect(summarizeFrameOutput(store(), state({ active: deployment() }), 2_000)).toMatchObject({
      mode: 'canvas',
      layoutName: 'Local Layout',
      albumName: 'Wall Album',
      canvasId: 'canvas-1',
      canvasName: 'Preview Wall',
      canvasRevision: 3,
      slotId: 'slot-2',
      marker: 2,
      count: 2,
      effectiveAt: 1_000,
      releaseAt: null,
    })
  })

  it('promotes an elapsed pending deployment to live canvas', () => {
    expect(summarizeFrameOutput(store(), state({ pending: deployment({ effectiveAt: 1_500 }) }), 2_000).mode).toBe('canvas')
  })

  it('reports a future pending canvas as scheduled and keeps local layout visible', () => {
    expect(summarizeFrameOutput(store(), state({ pending: deployment({ effectiveAt: 5_000 }) }), 2_000)).toMatchObject({
      mode: 'scheduled',
      layoutName: 'Local Layout',
      canvasName: 'Preview Wall',
      albumName: 'Wall Album',
      effectiveAt: 5_000,
    })
  })

  it('reports active pre-roll as scheduled', () => {
    expect(summarizeFrameOutput(store(), state({ active: deployment({ effectiveAt: 5_000 }) }), 2_000).mode).toBe('scheduled')
  })

  it('ignores a released active deployment', () => {
    expect(summarizeFrameOutput(store(), state({ active: deployment({ releaseAt: 1_500 }) }), 2_000).mode).toBe('local')
  })

  it('reports an active identify request over the canvas', () => {
    expect(summarizeFrameOutput(store(), state({
      active: deployment(),
      identify: {
        until: 5_000,
        canvasName: 'Preview Wall',
        frameId: 'frame-b',
        label: 'Right screen',
        marker: 2,
        count: 2,
      },
    }), 2_000)).toMatchObject({
      mode: 'identify',
      canvasName: 'Preview Wall',
      marker: 2,
      count: 2,
      identifyUntil: 5_000,
    })
  })

  it('ignores an expired identify request', () => {
    expect(summarizeFrameOutput(store(), state({
      identify: { until: 1_000, canvasName: 'Preview Wall', frameId: 'frame-b', label: null, marker: 2, count: 2 },
    }), 2_000).mode).toBe('local')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/frame-output.test.ts`

Expected: FAIL with `Cannot find module '@/lib/frame-output'`.

- [ ] **Step 3: Write minimal implementation**

Create `lib/frame-output.ts`:

```ts
import { clockParts, resolveDisplay } from '@/lib/schedule'
import type { Album, CanvasState, FrameStore, Layout } from '@/lib/types'

export type FrameOutputMode = 'local' | 'scheduled' | 'canvas' | 'identify'

export type FrameOutputSummary = {
  mode: FrameOutputMode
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

export type LocalFrameEnrollmentSummary = {
  instanceId: string
  endpointOrigin: string | null
  paired: boolean
  syncEnabled: boolean
  lastSyncAt: string | null
  lastError: string | null
  running: boolean
}

export type FrameOutputStore = Pick<FrameStore, 'activeId' | 'layouts' | 'albums' | 'schedule'>

function localSelection(store: FrameOutputStore, nowMs: number): { layout: Layout | null; album: Album | null } {
  const layouts = store.layouts ?? []
  const resolved = resolveDisplay({ ...store, layouts }, clockParts(new Date(nowMs)))
  const layout = resolved.layout ?? null
  const album = layout?.settings.albumId
    ? (store.albums ?? []).find((entry) => entry.id === layout.settings.albumId) ?? null
    : null
  return { layout, album }
}

function baseSummary(mode: FrameOutputMode, layout: Layout | null, albumName: string | null): FrameOutputSummary {
  return {
    mode,
    layoutId: layout?.id ?? null,
    layoutName: layout?.name ?? null,
    albumName,
    canvasId: null,
    canvasName: null,
    canvasRevision: null,
    slotId: null,
    marker: null,
    count: null,
    effectiveAt: null,
    releaseAt: null,
    identifyUntil: null,
  }
}

function deploymentSummary(
  deployment: CanvasState['active'],
  layout: Layout | null,
  mode: FrameOutputMode,
): FrameOutputSummary {
  if (!deployment) return baseSummary(mode, layout, null)
  const slotIndex = deployment.config.slots.findIndex((slot) => slot.id === deployment.slotId)
  return {
    ...baseSummary(mode, layout, deployment.album?.name ?? null),
    canvasId: deployment.canvasId,
    canvasName: deployment.name,
    canvasRevision: deployment.revision,
    slotId: deployment.slotId,
    marker: slotIndex >= 0 ? slotIndex + 1 : null,
    count: deployment.config.slots.length,
    effectiveAt: deployment.effectiveAt,
    releaseAt: deployment.releaseAt,
  }
}

export function summarizeFrameOutput(
  store: FrameOutputStore,
  canvas: CanvasState | null | undefined,
  nowMs = Date.now(),
): FrameOutputSummary {
  const { layout, album } = localSelection(store, nowMs)
  if (!canvas) return baseSummary('local', layout, album?.name ?? null)

  const liveCandidate = canvas.pending && nowMs >= canvas.pending.effectiveAt ? canvas.pending : canvas.active
  const live = liveCandidate &&
    nowMs >= liveCandidate.effectiveAt &&
    (liveCandidate.releaseAt === null || nowMs < liveCandidate.releaseAt)
    ? liveCandidate
    : null
  const preRoll = canvas.active &&
    nowMs < canvas.active.effectiveAt &&
    (canvas.active.releaseAt === null || nowMs < canvas.active.releaseAt)
    ? canvas.active
    : null
  const scheduled = preRoll ?? (canvas.pending && nowMs < canvas.pending.effectiveAt ? canvas.pending : null)
  const activeIdentify = canvas.identify && canvas.identify.until > nowMs ? canvas.identify : null

  if (activeIdentify) {
    const deployment = live ?? preRoll ?? scheduled ?? null
    const identifySummary = deployment
      ? deploymentSummary(deployment, layout, 'identify')
      : baseSummary('identify', layout, null)
    return {
      ...identifySummary,
      mode: 'identify',
      canvasId: deployment?.canvasId ?? null,
      canvasName: activeIdentify.canvasName,
      canvasRevision: deployment?.revision ?? null,
      slotId: deployment?.slotId ?? null,
      marker: activeIdentify.marker,
      count: activeIdentify.count,
      identifyUntil: activeIdentify.until,
    }
  }

  if (live) return deploymentSummary(live, layout, 'canvas')
  if (scheduled) return deploymentSummary(scheduled, layout, 'scheduled')
  return baseSummary('local', layout, album?.name ?? null)
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/frame-output.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/frame-output.ts tests/frame-output.test.ts
git commit -m "feat: summarize effective frame output"
```

---

### Task 2: Local enrollment summary and `/api/frames` metadata

**Files:**
- Create: `lib/frame-enrollment.ts`
- Modify: `app/api/frames/route.ts`
- Test: `tests/frame-output-api.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/frame-output-api.test.ts`:

```ts
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { NextRequest } from 'next/server'

const env = process.env as Record<string, string | undefined>

beforeAll(() => {
  delete env.FRAME_MODE
  delete env.DATABASE_URL
  env.FRAME_DB_PATH = ':memory:'
  env.FRAME_DATA_DIR = '/tmp/scratchpad/frame-output-api'
})

afterEach(() => {
  delete env.INSTANCE_ID
  delete env.SYNC_ENDPOINT
  delete env.SYNC_TOKEN
  delete env.SYNC_ENABLED
})

async function freshDb() {
  const { resetSqliteDb } = await import('@/lib/db/sqlite')
  resetSqliteDb()
  const { resetStoreCache } = await import('@/lib/store')
  resetStoreCache()
  const { runMigrations } = await import('@/lib/db/migrate')
  await runMigrations()
}

const baseStore = {
  activeId: 'layout-1',
  layouts: [{
    id: 'layout-1',
    name: 'Local Layout',
    createdAt: '2026-12-29T00:00:00.000Z',
    updatedAt: '2026-12-29T00:00:00.000Z',
    widgets: [],
    settings: {
      resolution: '1080x1920', background: '', dim: 0, locationName: '', lat: 0, lon: 0,
      units: 'metric', snap: true, gridSize: 20, albumId: null,
    },
  }],
  albums: [],
  presets: [],
  customFonts: [],
  schedule: { enabled: false, rules: [], night: { enabled: false, start: '22:00', end: '06:00', brightness: 50, warmth: 0, hideSeconds: false } },
  experiences: { enabled: false, rules: [], settings: { schoolHolidays: [] } },
}

async function seed() {
  const { getDb } = await import('@/lib/db')
  const { getTables } = await import('@/lib/db/tables')
  const { nanoid } = await import('nanoid')
  const db = getDb()
  const t = getTables()
  const now = new Date()
  await db.insert(t.frameDocuments).values({
    id: nanoid(10), identifier: 'home', name: 'Home frame', data: baseStore,
    createdAt: now, updatedAt: now, revision: 4, resolutionWidth: 1080, resolutionHeight: 1920,
  })
}

describe('GET /api/frames output metadata', () => {
  it('adds canvas output and local enrollment without leaking secrets', async () => {
    await freshDb()
    await seed()
    env.INSTANCE_ID = 'inst-local'
    env.SYNC_ENDPOINT = 'https://console.example.com/sync?token=hidden'
    env.SYNC_TOKEN = 'device-secret-token'
    const { putCanvasState } = await import('@/lib/canvas/state-store')
    await putCanvasState('inst-local', {
      v: 1,
      active: {
        canvasId: 'wall-1', name: 'Preview Wall', revision: 2, effectiveAt: 1, releaseAt: null, slotId: 's1',
        config: {
          arrangement: 'row', gap: 0, align: 'center',
          slots: [{ id: 's1', frameId: 'inst-local', offset: { x: 0, y: 0 }, scale: 1 }],
          background: '#000000', markers: 'identify', notifications: 'suppress',
          nightMode: 'inherit', maxFps: 30, bezelMode: 'show', unitMode: 'pixels',
        },
        album: { id: 'a1', name: 'Wall Album', scenes: [], order: 'sequence', crossfadeMs: 400 },
      },
      pending: null,
      identify: null,
    })
    const { GET } = await import('@/app/api/frames/route')
    const res = await GET()
    const body = await res.json()
    const home = body.find((frame: { id: string }) => frame.id === 'home')
    expect(home.output).toMatchObject({
      mode: 'canvas',
      canvasId: 'wall-1',
      canvasName: 'Preview Wall',
      albumName: 'Wall Album',
      marker: 1,
      count: 1,
    })
    expect(home.enrollment).toEqual({
      instanceId: 'inst-local',
      endpointOrigin: 'https://console.example.com',
      paired: true,
      syncEnabled: true,
      lastSyncAt: null,
      lastError: null,
      running: false,
    })
    expect(JSON.stringify(body)).not.toContain('device-secret-token')
    expect(JSON.stringify(body)).not.toContain('hidden')
  })

  it('keeps console frame responses free of local enrollment metadata', async () => {
    await freshDb()
    await seed()
    const { GET } = await import('@/app/api/frames/route')
    const res = await GET()
    const body = await res.json()
    expect(body[0].output.mode).toBe('local')
    expect(body[0].enrollment).toBeUndefined()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/frame-output-api.test.ts`

Expected: FAIL because `output` and `enrollment` are missing.

- [ ] **Step 3: Implement enrollment summary and route changes**

Create `lib/frame-enrollment.ts`:

```ts
import type { LocalFrameEnrollmentSummary } from '@/lib/frame-output'
import { getSyncState } from '@/lib/sync/client'

export function getLocalEnrollmentSummary(): LocalFrameEnrollmentSummary | null {
  const instanceId = process.env.INSTANCE_ID
  if (!instanceId) return null
  const endpoint = process.env.SYNC_ENDPOINT
  let endpointOrigin: string | null = null
  if (endpoint) {
    try {
      endpointOrigin = new URL(endpoint).origin
    } catch {
      endpointOrigin = null
    }
  }
  const syncState = getSyncState()
  return {
    instanceId,
    endpointOrigin,
    paired: Boolean(instanceId && endpoint && process.env.SYNC_TOKEN),
    syncEnabled: process.env.SYNC_ENABLED !== 'false',
    lastSyncAt: syncState.lastSyncAt,
    lastError: syncState.lastError,
    running: syncState.running,
  }
}
```

Modify `app/api/frames/route.ts` imports and `GET`:

```ts
import { CANVAS_LIBRARY_ID, isLibraryFrame } from '@/lib/canvas/library'
import { listCanvasStates } from '@/lib/canvas/state-store'
import { summarizeFrameOutput } from '@/lib/frame-output'
import { getLocalEnrollmentSummary } from '@/lib/frame-enrollment'
import { remoteEntityId } from '@/lib/sync/ids'
```

Replace `GET()` with:

```ts
export async function GET() {
  const frameDocuments = getTables().frameDocuments
  const [documents, canvasRows] = await Promise.all([
    getDb().select().from(frameDocuments)
      .where(ne(frameDocuments.identifier, CANVAS_LIBRARY_ID))
      .orderBy(desc(frameDocuments.updatedAt)),
    listCanvasStates(),
  ])
  const now = new Date()
  const canvasById = new Map(canvasRows.map((row) => [row.instanceId, row]))
  const enrollment = getLocalEnrollmentSummary()
  return NextResponse.json(await Promise.all(documents.map(async (document) => {
    const store = document.data as FrameStore
    const display = resolveDisplay(store, clockParts(now))
    const row = canvasById.get(remoteEntityId(document.identifier))
    const output = summarizeFrameOutput(store, row?.data ?? null, now.getTime())
    return {
      id: document.identifier,
      name: document.name,
      layoutId: display.layout?.id ?? null,
      layoutName: display.layout?.name ?? null,
      layouts: store.layouts.map((layout) => ({ id: layout.id, name: layout.name })),
      resolutionWidth: document.resolutionWidth,
      resolutionHeight: document.resolutionHeight,
      screenWidthMm: document.screenWidthMm,
      screenHeightMm: document.screenHeightMm,
      updatedAt: document.updatedAt,
      output,
      ...(enrollment && document.identifier === 'home' ? { enrollment } : {}),
    }
  })))
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/frame-output-api.test.ts tests/frame-switcher.test.ts tests/canvas-library-guards.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/frame-enrollment.ts app/api/frames/route.ts tests/frame-output-api.test.ts
git commit -m "feat: expose frame output and enrollment metadata"
```

---

### Task 3: CanvasStage viewport, preview component, and canvas hook

**Files:**
- Modify: `components/frame/canvas/canvas-stage.tsx`
- Create: `components/frame/canvas/canvas-output-preview.tsx`
- Create: `hooks/use-canvas-output.ts`
- Test: `tests/canvas-output-preview.test.tsx`

- [ ] **Step 1: Write the failing test**

Create `tests/canvas-output-preview.test.tsx`:

```tsx
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { CanvasOutputPreview } from '@/components/frame/canvas/canvas-output-preview'
import { SYSTEM_CLOCK } from '@/lib/canvas/clock'
import type { CanvasRenderModel } from '@/lib/canvas/render-model'

vi.mock('@/components/frame/canvas/canvas-stage', () => ({
  CanvasStage: ({ viewport }: { viewport?: { width: number; height: number } }) => (
    <div data-testid="stage" data-width={viewport?.width ?? 'window'} data-height={viewport?.height ?? 'window'} />
  ),
}))

const model: CanvasRenderModel = {
  takeover: null,
  plan: null,
  render: null,
  identify: null,
  layers: [],
  slotRect: null,
  bezelMode: 'show',
  gaps: [],
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('CanvasOutputPreview', () => {
  it('passes the measured container viewport to CanvasStage and does not post reports', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('ResizeObserver', class {
      private callback: ResizeObserverCallback
      constructor(callback: ResizeObserverCallback) { this.callback = callback }
      observe() {
        this.callback([], this as unknown as ResizeObserver)
      }
      disconnect() {}
      unobserve() {}
    })
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 320, bottom: 180, width: 320, height: 180, toJSON: () => ({}),
    } as DOMRect)

    render(
      <CanvasOutputPreview
        model={model}
        clock={SYSTEM_CLOCK}
        syncedNow={() => 1_000}
        night={null}
        frameId="home"
      />,
    )

    const stage = screen.getByTestId('stage')
    expect(stage.getAttribute('data-width')).toBe('320')
    expect(stage.getAttribute('data-height')).toBe('180')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(rectSpy).toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/canvas-output-preview.test.tsx`

Expected: FAIL with `Cannot find module '@/components/frame/canvas/canvas-output-preview'`.

- [ ] **Step 3: Implement viewport prop, preview component, and hook**

Modify `components/frame/canvas/canvas-stage.tsx` props:

```ts
export function CanvasStage({
  model,
  clock,
  syncedNow,
  night,
  frameId,
  onFps,
  viewport: viewportProp,
}: {
  model: CanvasRenderModel
  clock: CanvasClock
  syncedNow: () => number
  night: NightMode | null
  frameId: string
  onFps?: (fpsAvg: number) => void
  viewport?: { width: number; height: number }
}) {
  const measuredViewport = useViewport()
  const viewport = viewportProp ?? measuredViewport
```

Update the `if (!takeover)` return in `CanvasStage`:

```tsx
  if (!takeover) {
    return (
      <div
        className={viewportProp
          ? 'relative overflow-hidden bg-black'
          : 'relative h-dvh w-screen overflow-hidden bg-black'}
        style={viewportProp ? { width: viewportProp.width, height: viewportProp.height } : undefined}
        data-canvas-frame={frameId}
      >
        <IdentifyOverlay model={model} clock={clock} syncedNow={syncedNow} frameId={frameId} />
        {night && <NightOverlay night={night} />}
      </div>
    )
  }
```

Create `components/frame/canvas/canvas-output-preview.tsx`:

```tsx
'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import type { CanvasClock } from '@/lib/canvas/clock'
import type { CanvasRenderModel } from '@/lib/canvas/render-model'
import type { NightMode } from '@/lib/types'
import { CanvasStage } from './canvas-stage'

function useMeasuredSize(ref: React.RefObject<HTMLDivElement | null>) {
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const update = () => {
      const rect = element.getBoundingClientRect()
      const next = { width: Math.round(rect.width), height: Math.round(rect.height) }
      setSize((previous) => previous.width === next.width && previous.height === next.height ? previous : next)
    }
    update()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])
  return size
}

export function CanvasOutputPreview({
  model,
  clock,
  syncedNow,
  night,
  frameId,
}: {
  model: CanvasRenderModel
  clock: CanvasClock
  syncedNow: () => number
  night: NightMode | null
  frameId: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const size = useMeasuredSize(ref)
  return (
    <div ref={ref} className="flex h-full w-full items-center justify-center overflow-hidden bg-black">
      {size.width > 0 && size.height > 0 ? (
        <CanvasStage
          model={model}
          clock={clock}
          syncedNow={syncedNow}
          night={night}
          frameId={frameId}
          viewport={size}
        />
      ) : null}
    </div>
  )
}
```

Create `hooks/use-canvas-output.ts`:

```ts
'use client'

import { useEffect, useState } from 'react'
import useSWR from 'swr'
import type { CanvasClock } from '@/lib/canvas/clock'
import { SYSTEM_CLOCK } from '@/lib/canvas/clock'
import { canvasRenderModel, nextCanvasDeadlineMs } from '@/lib/canvas/render-model'
import { scheduleCanvasDeadline } from '@/lib/canvas/stage'
import { useCanvasClock } from '@/components/frame/canvas/use-canvas-clock'
import type { CanvasState } from '@/lib/types'

export type CanvasSnapshot = {
  revision: number
  state: CanvasState | null
  clock: CanvasClock
  frame?: { id?: string; screenWidthMm?: number | null; screenHeightMm?: number | null } | null
  frames?: { id: string; screenWidthMm?: number | null; screenHeightMm?: number | null }[] | null
}

const fetcher = async (url: string) => {
  const response = await fetch(url, {
    cache: 'no-store',
    headers: { 'Cache-Control': 'no-cache' },
  })
  if (!response.ok) throw new Error('Request failed')
  return response.json()
}

export function useCanvasOutput(frameId: string, enabled = true) {
  const { data, error, isLoading } = useSWR<CanvasSnapshot>(
    enabled ? `/api/canvas/state?frame=${encodeURIComponent(frameId)}` : null,
    fetcher,
    {
      refreshInterval: 5_000,
      dedupingInterval: 1_000,
      revalidateOnFocus: false,
    },
  )
  const syncedClock = useCanvasClock(data?.clock ?? SYSTEM_CLOCK)
  const syncedNow = syncedClock.now
  const frames = data?.frames?.length
    ? data.frames
    : data?.frame
      ? [{ id: frameId, screenWidthMm: data.frame.screenWidthMm ?? null, screenHeightMm: data.frame.screenHeightMm ?? null }]
      : [{ id: frameId, screenWidthMm: null, screenHeightMm: null }]
  const model = data ? canvasRenderModel(data.state, syncedNow(), 0, frames) : null
  const nextDeadline = nextCanvasDeadlineMs(data?.state ?? null, syncedNow())
  const [, bumpDeadline] = useState(0)

  useEffect(() => {
    if (nextDeadline === null) return
    return scheduleCanvasDeadline({
      deadline: nextDeadline,
      syncedNow,
      setTimer: (callback, delay) => window.setTimeout(callback, delay),
      clearTimer: (handle) => window.clearTimeout(handle),
      onDue: () => bumpDeadline((value) => value + 1),
    })
  }, [nextDeadline, syncedNow])

  return {
    snapshot: data ?? null,
    model,
    clock: data?.clock ?? SYSTEM_CLOCK,
    syncedNow,
    frameId,
    revision: data?.revision ?? null,
    loading: enabled && (isLoading || (!data && !error)),
    error: error instanceof Error ? error.message : error ? 'Request failed' : null,
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/canvas-output-preview.test.tsx tests/canvas-display.test.ts tests/use-canvas-clock.test.tsx`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add components/frame/canvas/canvas-stage.tsx components/frame/canvas/canvas-output-preview.tsx hooks/use-canvas-output.ts tests/canvas-output-preview.test.tsx
git commit -m "feat: add measured canvas output preview"
```

---

### Task 4: Local output status strip

**Files:**
- Create: `components/editor/frame-output-status.tsx`
- Test: `tests/frame-output-status.test.tsx`

- [ ] **Step 1: Write the failing test**

Create `tests/frame-output-status.test.tsx`:

```tsx
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { FrameOutputStatus } from '@/components/editor/frame-output-status'
import type { FrameOutputSummary, LocalFrameEnrollmentSummary } from '@/lib/frame-output'

const NOW = Date.parse('2026-12-29T12:00:00.000Z')

const enrollment: LocalFrameEnrollmentSummary = {
  instanceId: 'frame-abc',
  endpointOrigin: 'https://console.example.com',
  paired: true,
  syncEnabled: true,
  lastSyncAt: '2026-12-29T11:58:00.000Z',
  lastError: null,
  running: false,
}

function output(overrides: Partial<FrameOutputSummary> = {}): FrameOutputSummary {
  return {
    mode: 'local',
    layoutId: 'l1',
    layoutName: 'Morning',
    albumName: 'Favourite places',
    canvasId: null,
    canvasName: null,
    canvasRevision: null,
    slotId: null,
    marker: null,
    count: null,
    effectiveAt: null,
    releaseAt: null,
    identifyUntil: null,
    ...overrides,
  }
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('FrameOutputStatus', () => {
  it('shows enrollment and local layout output', () => {
    render(<FrameOutputStatus enrollment={enrollment} output={output()} nowMs={NOW} />)
    expect(screen.getByText(/Enrolled as frame-abc at console.example.com/)).toBeTruthy()
    expect(screen.getByText(/Synced 2m ago/)).toBeTruthy()
    expect(screen.getByText('Screen: local layout Morning, album Favourite places')).toBeTruthy()
  })

  it('shows live canvas output and the local edit toggle', () => {
    const onToggle = vi.fn()
    render(
      <FrameOutputStatus
        enrollment={enrollment}
        output={output({ mode: 'canvas', canvasName: 'Wall', albumName: 'Sync Check', marker: 2, count: 3 })}
        nowMs={NOW}
        liveOutputActive
        onToggleLocalEditor={onToggle}
      />,
    )
    expect(screen.getByText('Screen: canvas Wall, album Sync Check, slot 2 of 3')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Edit local layout' }))
    expect(onToggle).toHaveBeenCalledOnce()
  })

  it('shows scheduled countdown and identify state', () => {
    const { rerender } = render(
      <FrameOutputStatus
        enrollment={enrollment}
        output={output({ mode: 'scheduled', canvasName: 'Wall', albumName: 'Sync Check', effectiveAt: NOW + 42_000 })}
        nowMs={NOW}
      />,
    )
    expect(screen.getByText(/Canvas Wall starts in 42s; screen still shows Morning/)).toBeTruthy()
    rerender(
      <FrameOutputStatus
        enrollment={enrollment}
        output={output({ mode: 'identify', canvasName: 'Wall', marker: 2, count: 3 })}
        nowMs={NOW}
      />,
    )
    expect(screen.getByText('Identifying canvas Wall, slot 2 of 3')).toBeTruthy()
  })

  it('shows paused sync, errors, and unconfirmed canvas state', () => {
    const { rerender } = render(
      <FrameOutputStatus
        enrollment={{ ...enrollment, syncEnabled: false }}
        output={output()}
        nowMs={NOW}
        canvasError="Request failed"
      />,
    )
    expect(screen.getByText(/Sync paused/)).toBeTruthy()
    expect(screen.getByText(/Unable to confirm live output/)).toBeTruthy()
    rerender(<FrameOutputStatus enrollment={null} output={null} nowMs={NOW} loading />)
    expect(screen.getByText(/Checking live output/)).toBeTruthy()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/frame-output-status.test.tsx`

Expected: FAIL with `Cannot find module '@/components/editor/frame-output-status'`.

- [ ] **Step 3: Implement the status strip**

Create `components/editor/frame-output-status.tsx`:

```tsx
'use client'

import type { FrameOutputSummary, LocalFrameEnrollmentSummary } from '@/lib/frame-output'
import { formatRelative } from './frame-admin/format'
import { StatusBadge } from './frame-admin/status-badge'
import { EditorButton } from './controls'

function formatCountdown(ms: number): string {
  const seconds = Math.max(1, Math.ceil(ms / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  return `${hours}h`
}

function syncText(enrollment: LocalFrameEnrollmentSummary, nowMs: number): string {
  if (!enrollment.syncEnabled) return 'Sync paused'
  if (enrollment.running) return 'Syncing'
  if (enrollment.lastError) return enrollment.lastError
  if (!enrollment.paired) return 'Sync not configured'
  if (enrollment.lastSyncAt) return `Synced ${formatRelative(enrollment.lastSyncAt, nowMs)}`
  return 'Waiting for first sync'
}

export function outputSourceText(output: FrameOutputSummary | null, nowMs: number): string | null {
  if (!output) return null
  if (output.mode === 'local') {
    const layout = output.layoutName ?? 'Untitled layout'
    return `Screen: local layout ${layout}${output.albumName ? `, album ${output.albumName}` : ''}`
  }
  if (output.mode === 'canvas') {
    const slot = output.marker != null ? `, slot ${output.marker} of ${output.count ?? output.marker}` : ''
    return `Screen: canvas ${output.canvasName ?? 'Canvas'}${output.albumName ? `, album ${output.albumName}` : ''}${slot}`
  }
  if (output.mode === 'scheduled') {
    const starts = output.effectiveAt != null ? ` starts in ${formatCountdown(output.effectiveAt - nowMs)}` : ' is scheduled'
    return `Canvas ${output.canvasName ?? 'Canvas'}${starts}; screen still shows ${output.layoutName ?? 'the local layout'}`
  }
  const slot = output.marker != null ? `, slot ${output.marker} of ${output.count ?? output.marker}` : ''
  return `Identifying canvas ${output.canvasName ?? 'Canvas'}${slot}`
}

export function FrameOutputStatus({
  enrollment,
  output,
  nowMs,
  canvasError,
  loading = false,
  liveOutputActive = false,
  editingLocal = false,
  onToggleLocalEditor,
}: {
  enrollment: LocalFrameEnrollmentSummary | null
  output: FrameOutputSummary | null
  nowMs: number
  canvasError?: string | null
  loading?: boolean
  liveOutputActive?: boolean
  editingLocal?: boolean
  onToggleLocalEditor?: () => void
}) {
  if (!enrollment && !output && !canvasError && !loading) return null
  const source = loading ? 'Checking live output...' : outputSourceText(output, nowMs)
  const enrollmentTone = enrollment?.syncEnabled === false || enrollment?.lastError ? 'warning' : 'info'
  const sourceTone = canvasError ? 'danger' : liveOutputActive ? 'warning' : 'neutral'

  return (
    <section aria-label="Frame output status" className="flex max-w-2xl flex-col gap-1.5 rounded-lg border border-border bg-card/95 px-3 py-2 text-xs shadow-lg backdrop-blur">
      {enrollment ? (
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone={enrollmentTone} dot>Enrolled</StatusBadge>
          <span className="min-w-0 truncate text-foreground">
            Enrolled as <span className="font-mono">{enrollment.instanceId}</span>
            {enrollment.endpointOrigin ? <> at {enrollment.endpointOrigin}</> : null}
          </span>
          <span className="text-muted-foreground">{syncText(enrollment, nowMs)}</span>
        </div>
      ) : null}
      {canvasError ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
          <StatusBadge tone="danger" dot>Warning</StatusBadge>
          <span>Unable to confirm live output: {canvasError}</span>
        </div>
      ) : null}
      {source ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone={sourceTone} dot>Output</StatusBadge>
            <span role="status" className="text-foreground">{source}</span>
          </div>
          {onToggleLocalEditor ? (
            <EditorButton
              type="button"
              variant="secondary"
              className="h-7 px-2 text-xs"
              onClick={onToggleLocalEditor}
            >
              {liveOutputActive && !editingLocal ? 'Edit local layout' : 'Show live output'}
            </EditorButton>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/frame-output-status.test.tsx tests/editor-visual-consistency.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add components/editor/frame-output-status.tsx tests/frame-output-status.test.tsx
git commit -m "feat: add frame output status strip"
```

---

### Task 5: Canvas-aware Preview overlay

**Files:**
- Modify: `components/editor/preview-overlay.tsx`
- Test: `tests/preview-overlay.test.tsx`

- [ ] **Step 1: Write the failing test**

Create `tests/preview-overlay.test.tsx`:

```tsx
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { PreviewOverlay } from '@/components/editor/preview-overlay'
import { SYSTEM_CLOCK } from '@/lib/canvas/clock'
import type { CanvasRenderModel } from '@/lib/canvas/render-model'
import { DEFAULT_SETTINGS } from '@/lib/store'

vi.mock('@/components/frame/canvas/canvas-output-preview', () => ({
  CanvasOutputPreview: () => <div data-testid="canvas-output-preview" />,
}))

const model: CanvasRenderModel = {
  takeover: null,
  plan: null,
  render: null,
  identify: null,
  layers: [],
  slotRect: null,
  bezelMode: 'show',
  gaps: [],
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const base = {
  name: 'Local Layout',
  widgets: [],
  settings: DEFAULT_SETTINGS,
  weather: null,
  now: new Date('2026-12-29T12:00:00.000Z'),
  album: null,
  night: null,
  onClose: vi.fn(),
}

describe('PreviewOverlay', () => {
  it('keeps the local preview when no canvas output is passed', () => {
    render(<PreviewOverlay {...base} />)
    expect(screen.getByRole('dialog', { name: 'Preview of Local Layout' })).toBeTruthy()
    expect(screen.getByText(/Live preview at/)).toBeTruthy()
    expect(screen.queryByTestId('canvas-output-preview')).toBeNull()
  })

  it('shows the canvas output and source title when canvas preview is active', () => {
    render(
      <PreviewOverlay
        {...base}
        canvas={{
          model,
          clock: SYSTEM_CLOCK,
          syncedNow: () => 1_000,
          night: null,
          frameId: 'home',
          title: 'Canvas Preview Wall',
          detail: 'Album Wall Album · Slot 1 of 1',
        }}
      />,
    )
    expect(screen.getByRole('dialog', { name: 'Preview of Canvas Preview Wall' })).toBeTruthy()
    expect(screen.getByText(/Live canvas output · Album Wall Album · Slot 1 of 1/)).toBeTruthy()
    expect(screen.getByTestId('canvas-output-preview')).toBeTruthy()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/preview-overlay.test.tsx`

Expected: FAIL because the `canvas` prop and canvas branch do not exist.

- [ ] **Step 3: Implement canvas preview mode**

Modify `components/editor/preview-overlay.tsx`:

```tsx
import type { CanvasClock } from '@/lib/canvas/clock'
import type { CanvasRenderModel } from '@/lib/canvas/render-model'
import { CanvasOutputPreview } from '@/components/frame/canvas/canvas-output-preview'

export type PreviewCanvas = {
  model: CanvasRenderModel
  clock: CanvasClock
  syncedNow: () => number
  night: NightMode | null
  frameId: string
  title: string
  detail?: string
}

type PreviewOverlayProps = {
  name: string
  widgets: Widget[]
  settings: LayoutSettings
  weather: WeatherData | null
  now: Date | null
  album: Album | null
  night: NightMode | null
  decision?: DisplayDecision | null
  canvas?: PreviewCanvas | null
  onClose: () => void
}
```

Update the component signature and body:

```tsx
export function PreviewOverlay({ name, widgets, settings, weather, now, album, night, decision, canvas = null, onClose }: PreviewOverlayProps) {
  const ref = useRef<HTMLDivElement>(null)
  const scale = useFitScale(ref)
  const heading = canvas ? canvas.title : name
  const subtitle = canvas
    ? canvas.detail ? `Live canvas output · ${canvas.detail}` : 'Live canvas output'
    : `Live preview at ${settings.resolution.replace('x', ' × ')}${weather?.sample ? ' · sample weather' : ' · live weather'}${night ? ' · night mode' : ''}`
  return (
    <div role="dialog" aria-modal="true" aria-label={`Preview of ${heading}`} className="fixed inset-0 z-50 flex flex-col bg-background">
      <div className="editor-panel flex h-12 shrink-0 items-center justify-between border-b border-border px-4">
        <div>
          <p className="text-sm font-semibold text-foreground">{heading}</p>
          <p className="text-xs text-muted-foreground">{subtitle}</p>
        </div>
        <EditorButton
          type="button"
          variant="secondary"
          autoFocus
          onClick={onClose}
          className="h-9 bg-secondary px-3 text-sm hover:bg-secondary/70"
        >
          <X className="size-4" aria-hidden />
          Close
          <kbd className="ml-1 rounded bg-card px-1.5 font-mono text-[10px] text-muted-foreground">Esc</kbd>
        </EditorButton>
      </div>
      <div ref={ref} className="flex min-h-0 flex-1 items-center justify-center">
        {canvas ? (
          <div className="h-full w-full">
            <CanvasOutputPreview
              model={canvas.model}
              clock={canvas.clock}
              syncedNow={canvas.syncedNow}
              night={canvas.night}
              frameId={canvas.frameId}
            />
          </div>
        ) : (
          <div className="overflow-hidden rounded-[18px]" style={{ boxShadow: '0 0 0 12px var(--bezel), 0 40px 100px -20px rgba(0,0,0,0.7)' }}>
            <FrameScene widgets={widgets} settings={settings} weather={weather} now={now} album={album} scale={scale} night={night} decision={decision}>
              <FrameNoticeLayer />
            </FrameScene>
          </div>
        )}
      </div>
    </div>
  )
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/preview-overlay.test.tsx tests/editor-visual-consistency.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add components/editor/preview-overlay.tsx tests/preview-overlay.test.tsx
git commit -m "feat: render canvas output in preview overlay"
```

---

### Task 6: Frame directory enrollment and output lines

**Files:**
- Modify: `components/editor/frame-switcher.tsx`
- Test: `tests/frame-switcher.test.ts`

- [ ] **Step 1: Write the failing test**

Append to `tests/frame-switcher.test.ts` inside `describe('FrameSwitcher frame list', ...)`:

```ts
  it('renders enrollment and canvas output metadata when present', () => {
    state.frames = [{
      ...frame,
      id: 'inst-1',
      name: 'Lobby screen',
      output: {
        mode: 'canvas',
        layoutId: 'l1',
        layoutName: 'Local Layout',
        albumName: 'Sync Check',
        canvasId: 'wall-1',
        canvasName: 'Preview Wall',
        canvasRevision: 2,
        slotId: 's1',
        marker: 2,
        count: 3,
        effectiveAt: 1,
        releaseAt: null,
        identifyUntil: null,
      },
      enrollment: {
        instanceId: 'inst-1',
        endpointOrigin: 'https://console.example.com',
        paired: true,
        syncEnabled: true,
        lastSyncAt: new Date().toISOString(),
        lastError: null,
        running: false,
      },
    }]
    const html = render()
    expect(html).toContain('Enrolled as')
    expect(html).toContain('inst-1')
    expect(html).toContain('https://console.example.com')
    expect(html).toContain('Screen: canvas Preview Wall, album Sync Check, slot 2 of 3')
  })
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/frame-switcher.test.ts`

Expected: FAIL because enrollment and canvas output are not rendered.

- [ ] **Step 3: Implement metadata rendering and local polling**

Modify `components/editor/frame-switcher.tsx`:

```ts
import type { FrameOutputSummary, LocalFrameEnrollmentSummary } from '@/lib/frame-output'
import { formatRelative } from './frame-admin/format'

export type Frame = {
  id: string
  name: string
  layoutId: string | null
  layoutName: string | null
  layouts: { id: string; name: string }[]
  resolutionWidth: number
  resolutionHeight: number
  screenWidthMm: number | null
  screenHeightMm: number | null
  output?: FrameOutputSummary
  enrollment?: LocalFrameEnrollmentSummary
}

function outputLine(output: FrameOutputSummary): string {
  if (output.mode === 'local') {
    return `Screen: local layout ${output.layoutName ?? 'Untitled'}${output.albumName ? `, album ${output.albumName}` : ''}`
  }
  if (output.mode === 'canvas') {
    const slot = output.marker != null ? `, slot ${output.marker} of ${output.count ?? output.marker}` : ''
    return `Screen: canvas ${output.canvasName ?? 'Canvas'}${output.albumName ? `, album ${output.albumName}` : ''}${slot}`
  }
  if (output.mode === 'scheduled') {
    return `Scheduled canvas ${output.canvasName ?? 'Canvas'}${output.albumName ? `, album ${output.albumName}` : ''}`
  }
  const slot = output.marker != null ? `, slot ${output.marker} of ${output.count ?? output.marker}` : ''
  return `Identifying canvas ${output.canvasName ?? 'Canvas'}${slot}`
}

function enrollmentLine(enrollment: LocalFrameEnrollmentSummary): string {
  const status = !enrollment.syncEnabled
    ? 'Sync paused'
    : !enrollment.paired
      ? 'Sync not configured'
      : enrollment.running
        ? 'Syncing'
        : enrollment.lastError
          ? enrollment.lastError
          : enrollment.lastSyncAt
            ? `Synced ${formatRelative(enrollment.lastSyncAt)}`
            : 'Waiting for first sync'
  return `Enrolled as ${enrollment.instanceId}${enrollment.endpointOrigin ? ` at ${enrollment.endpointOrigin}` : ''} · ${status}`
}
```

Change SWR options:

```ts
const { data, mutate } = useSWR<Frame[]>('/api/frames', fetchFrames, {
  revalidateOnFocus: true,
  refreshInterval: singleFrame ? 10_000 : 0,
})
```

In the popover header description, add the enrollment line for the local frame:

```tsx
const localEnrollment = frames.find((frame) => frame.enrollment)?.enrollment ?? null
```

```tsx
<div className="min-w-0">
  <p className="text-sm font-semibold">Frame directory</p>
  <p className="mt-0.5 text-xs text-muted-foreground">
    {singleFrame ? 'This screen manages only the home frame.' : 'Target specs and the layout assigned to each screen.'}
  </p>
  {localEnrollment ? <p className="mt-1 text-[11px] text-muted-foreground">{enrollmentLine(localEnrollment)}</p> : null}
</div>
```

Inside each frame card after the resolution line, render output metadata:

```tsx
{frame.output ? (
  <p className={`mt-1 text-[11px] ${frame.output.mode === 'local' ? 'text-muted-foreground' : 'text-primary'}`}>
    {outputLine(frame.output)}
  </p>
) : null}
```

Change the local layout selector label and add a note for non-local output:

```tsx
<SelectTrigger size="sm" aria-label={`Local layout for ${frame.name}`} className="h-7 text-xs">
```

```tsx
{frame.output && frame.output.mode !== 'local' ? (
  <p className="mt-1 text-[10px] text-muted-foreground">Local layout is overridden while the canvas is active.</p>
) : null}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/frame-switcher.test.ts tests/frame-output-api.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add components/editor/frame-switcher.tsx tests/frame-switcher.test.ts
git commit -m "feat: show enrollment and canvas output in frame directory"
```

---

### Task 7: Local frame service and fleet/status routes

**Files:**
- Create: `lib/local-frame/id.ts`
- Create: `lib/local-frame/http.ts`
- Create: `lib/local-frame/service.ts`
- Create: `app/api/admin/frame/fleet/route.ts`
- Create: `app/api/admin/frame/status/route.ts`
- Test: `tests/local-frame-service.test.ts`
- Test: `tests/local-frame-routes.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `tests/local-frame-service.test.ts`:

```ts
import { afterEach, beforeAll, describe, expect, it } from 'vitest'

const env = process.env as Record<string, string | undefined>

beforeAll(() => {
  delete env.FRAME_MODE
  delete env.DATABASE_URL
  delete env.CONSOLE_ADMIN_TOKEN
  env.FRAME_DB_PATH = ':memory:'
  env.FRAME_DATA_DIR = '/tmp/scratchpad/local-frame-service'
})

afterEach(() => {
  delete env.INSTANCE_ID
  delete env.SYNC_ENDPOINT
  delete env.SYNC_TOKEN
  delete env.SYNC_ENABLED
})

async function freshDb() {
  const { resetSqliteDb } = await import('@/lib/db/sqlite')
  resetSqliteDb()
  const { resetStoreCache } = await import('@/lib/store')
  resetStoreCache()
  const { runMigrations } = await import('@/lib/db/migrate')
  await runMigrations()
}

async function seed() {
  const { getDb } = await import('@/lib/db')
  const { getTables } = await import('@/lib/db/tables')
  const { seed: makeSeed } = await import('@/lib/store')
  const { nanoid } = await import('nanoid')
  const db = getDb()
  const t = getTables()
  const now = new Date()
  await db.insert(t.frameDocuments).values({
    id: nanoid(10), identifier: 'home', name: 'Home frame', data: makeSeed(),
    createdAt: now, updatedAt: now, revision: 4, resolutionWidth: 1080, resolutionHeight: 1920,
  })
}

describe('local frame dashboard service', () => {
  it('builds a single-frame fleet summary and dashboard from local data', async () => {
    await freshDb()
    await seed()
    env.INSTANCE_ID = 'local-1'
    env.SYNC_ENDPOINT = 'https://console.example.com'
    env.SYNC_TOKEN = 'local-token'
    const { putCanvasState } = await import('@/lib/canvas/state-store')
    await putCanvasState('local-1', {
      v: 1, active: null, pending: null,
      identify: { until: Date.now() + 60_000, canvasName: 'Preview Wall', frameId: 'local-1', label: null, marker: 1, count: 1 },
    })
    const { buildLocalDashboard, buildLocalFleetSummary } = await import('@/lib/local-frame/service')
    const fleet = await buildLocalFleetSummary()
    expect(fleet).toMatchObject({
      id: 'local-1',
      name: 'This frame',
      connectionState: 'online',
      revision: 4,
      resolutionWidth: 1080,
      resolutionHeight: 1920,
    })
    expect(typeof fleet.cpuUsagePct === 'number' || fleet.cpuUsagePct === null).toBe(true)

    const dashboard = await buildLocalDashboard()
    expect(dashboard.instance).toMatchObject({ id: 'local-1', connectionState: 'online' })
    expect(dashboard.frame).toMatchObject({ identifier: 'home', revision: 4, resolutionWidth: 1080, resolutionHeight: 1920 })
    expect(dashboard.telemetry).toMatchObject({ appVersion: expect.any(String), syncStatus: expect.any(String) })
    expect(dashboard.canvas?.revision).toBeGreaterThan(0)
    expect(dashboard.openConflictsCount).toBe(0)
    expect(Array.isArray(dashboard.recentCommands)).toBe(true)
  })
})
```

Create `tests/local-frame-routes.test.ts`:

```ts
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { NextRequest } from 'next/server'

const env = process.env as Record<string, string | undefined>

beforeAll(() => {
  delete env.FRAME_MODE
  delete env.DATABASE_URL
  env.FRAME_DB_PATH = ':memory:'
  env.FRAME_DATA_DIR = '/tmp/scratchpad/local-frame-routes'
})

afterEach(() => {
  delete env.INSTANCE_ID
  delete env.SYNC_ENDPOINT
  delete env.SYNC_TOKEN
  delete env.SYNC_ENABLED
})

async function freshDb() {
  const { resetSqliteDb } = await import('@/lib/db/sqlite')
  resetSqliteDb()
  const { resetStoreCache } = await import('@/lib/store')
  resetStoreCache()
  const { runMigrations } = await import('@/lib/db/migrate')
  await runMigrations()
}

describe('local frame dashboard routes', () => {
  it('returns 404 when INSTANCE_ID is unset', async () => {
    await freshDb()
    const { GET: fleet } = await import('@/app/api/admin/frame/fleet/route')
    const { GET: status } = await import('@/app/api/admin/frame/status/route')
    expect((await fleet()).status).toBe(404)
    expect((await status()).status).toBe(404)
  })

  it('returns one local frame summary and dashboard when INSTANCE_ID is set', async () => {
    await freshDb()
    env.INSTANCE_ID = 'local-1'
    env.SYNC_ENDPOINT = 'https://console.example.com'
    env.SYNC_TOKEN = 'local-token'
    const { GET: fleet } = await import('@/app/api/admin/frame/fleet/route')
    const { GET: status } = await import('@/app/api/admin/frame/status/route')
    const fleetRes = await fleet()
    expect(fleetRes.status).toBe(200)
    const fleetBody = await fleetRes.json()
    expect(fleetBody.frames).toHaveLength(1)
    expect(fleetBody.frames[0]).toMatchObject({ id: 'local-1', name: 'This frame', connectionState: 'online' })
    expect(fleetRes.headers.get('cache-control')).toContain('no-store')

    const statusRes = await status()
    expect(statusRes.status).toBe(200)
    const dashboard = await statusRes.json()
    expect(dashboard.instance.id).toBe('local-1')
    expect(dashboard).toHaveProperty('telemetry')
    expect(dashboard).toHaveProperty('recentCommands')
  })

  it('rejects invalid action bodies on the local actions route', async () => {
    await freshDb()
    env.INSTANCE_ID = 'local-1'
    const { POST } = await import('@/app/api/admin/frame/actions/route')
    const res = await POST(new NextRequest('http://frame:8808/api/admin/frame/actions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'not_real' }),
    }))
    expect(res.status).toBe(400)
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/local-frame-service.test.ts tests/local-frame-routes.test.ts`

Expected: FAIL because the local frame modules and routes do not exist.

- [ ] **Step 3: Implement local frame service and routes**

Create `lib/local-frame/id.ts`:

```ts
export function localFrameId(): string {
  return process.env.INSTANCE_ID ?? 'home'
}
```

Create `lib/local-frame/http.ts`:

```ts
import { NextResponse } from 'next/server'

export function requireLocalFrame(): NextResponse | null {
  if (!process.env.INSTANCE_ID) {
    return NextResponse.json({ error: 'not_found' }, { status: 404 })
  }
  return null
}
```

Create `lib/local-frame/service.ts`:

```ts
import { eq } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { getTables } from '@/lib/db/tables'
import { getCanvasState } from '@/lib/canvas/state-store'
import { getLocalEnrollmentSummary } from '@/lib/frame-enrollment'
import { computeUsagePct, type FleetFrameSummary, type InstanceCommandRecord, type InstanceDashboardData, type InstanceTelemetryPayload } from '@/lib/console/telemetry-types'
import { listInstanceCommands, recoverStaleCommands } from '@/lib/console/commands-service'
import { collectFrameTelemetry } from '@/lib/kiosk/telemetry'
import { conflictCount } from '@/lib/sync/queue'
import { remoteEntityId } from '@/lib/sync/ids'
import { localFrameId } from './id'

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

async function localFrameRow() {
  const { frameDocuments } = getTables()
  const [row] = await getDb().select().from(frameDocuments)
    .where(eq(frameDocuments.identifier, 'home'))
    .limit(1)
  return row ?? null
}

function latestUpdateCheck(commands: InstanceCommandRecord[]): { updateAvailable?: boolean; latestVersion?: string } {
  const completed = commands.find((command) =>
    command.action === 'app_update_check' &&
    command.status === 'completed' &&
    command.result?.data,
  )
  if (!completed || !completed.result?.data) return {}
  const data = completed.result.data
  return {
    updateAvailable: typeof data.updateAvailable === 'boolean' ? data.updateAvailable : undefined,
    latestVersion: typeof data.latestVersion === 'string' ? data.latestVersion : undefined,
  }
}

export async function buildLocalFleetSummary(): Promise<FleetFrameSummary> {
  const instanceId = localFrameId()
  const [telemetry, frame, commands] = await Promise.all([
    collectFrameTelemetry(),
    localFrameRow(),
    listInstanceCommands(instanceId, 25),
  ])
  const update = latestUpdateCheck(commands)
  const now = new Date().toISOString()
  return {
    id: instanceId,
    name: 'This frame',
    connectionState: 'online',
    lastSeenAt: now,
    createdAt: toIso(frame?.createdAt),
    revision: frame?.revision ?? null,
    resolutionWidth: frame?.resolutionWidth ?? null,
    resolutionHeight: frame?.resolutionHeight ?? null,
    appStatus: telemetry.appStatus,
    systemStatus: telemetry.systemStatus,
    appVersion: telemetry.appVersion ?? null,
    updateAvailable: update.updateAvailable ?? false,
    latestVersion: update.latestVersion ?? null,
    uptimeSeconds: telemetry.uptimeSeconds,
    cpuUsagePct: telemetry.cpuUsagePct ?? null,
    memoryUsagePct: computeUsagePct(telemetry.memoryUsedBytes, telemetry.memoryTotalBytes),
    storageUsagePct: computeUsagePct(telemetry.storageUsedBytes, telemetry.storageTotalBytes),
  }
}

export async function buildLocalDashboard(): Promise<InstanceDashboardData> {
  const instanceId = localFrameId()
  await recoverStaleCommands(instanceId)
  const [telemetry, frame, canvas, conflicts, commands, enrollment] = await Promise.all([
    collectFrameTelemetry(),
    localFrameRow(),
    getCanvasState(remoteEntityId('home')),
    conflictCount(),
    listInstanceCommands(instanceId, 25),
    Promise.resolve(getLocalEnrollmentSummary()),
  ])
  const update = latestUpdateCheck(commands)
  const now = new Date().toISOString()
  const telemetryPayload: InstanceTelemetryPayload = {
    ...telemetry,
    updateAvailable: update.updateAvailable ?? telemetry.updateAvailable ?? false,
    latestVersion: update.latestVersion ?? telemetry.latestVersion ?? null,
    details: {
      ...(telemetry.details ?? {}),
      ...(enrollment?.endpointOrigin ? { consoleEndpoint: enrollment.endpointOrigin } : {}),
    } as InstanceTelemetryPayload['details'],
  }
  return {
    instance: {
      id: instanceId,
      createdAt: toIso(frame?.createdAt),
      lastSeenAt: now,
      connectionState: 'online',
    },
    frame: frame
      ? {
          identifier: frame.identifier,
          name: frame.name,
          revision: frame.revision ?? null,
          updatedAt: toIso(frame.updatedAt),
          resolutionWidth: frame.resolutionWidth,
          resolutionHeight: frame.resolutionHeight,
          screenWidthMm: frame.screenWidthMm ?? null,
          screenHeightMm: frame.screenHeightMm ?? null,
        }
      : null,
    telemetry: {
      ...telemetryPayload,
      reportedAt: telemetryPayload.reportedAt ?? now,
      updatedAt: now,
    },
    canvas: canvas
      ? {
          revision: canvas.revision,
          reportedRevision: canvas.reportedRevision ?? null,
          viewportW: canvas.viewportW ?? null,
          viewportH: canvas.viewportH ?? null,
          fpsAvg: canvas.fpsAvg ?? null,
          reportedAt: toIso(canvas.reportedAt),
        }
      : null,
    openConflictsCount: conflicts,
    recentCommands: commands,
  }
}
```

Create `app/api/admin/frame/fleet/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { requireLocalFrame } from '@/lib/local-frame/http'
import { buildLocalFleetSummary } from '@/lib/local-frame/service'

export const dynamic = 'force-dynamic'

export async function GET() {
  const denied = requireLocalFrame()
  if (denied) return denied
  return NextResponse.json(
    { frames: [await buildLocalFleetSummary()] },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
```

Create `app/api/admin/frame/status/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { requireLocalFrame } from '@/lib/local-frame/http'
import { buildLocalDashboard } from '@/lib/local-frame/service'

export const dynamic = 'force-dynamic'

export async function GET() {
  const denied = requireLocalFrame()
  if (denied) return denied
  return NextResponse.json(await buildLocalDashboard(), {
    headers: { 'Cache-Control': 'no-store' },
  })
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/local-frame-service.test.ts tests/local-frame-routes.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/local-frame/id.ts lib/local-frame/http.ts lib/local-frame/service.ts app/api/admin/frame/fleet/route.ts app/api/admin/frame/status/route.ts tests/local-frame-service.test.ts tests/local-frame-routes.test.ts
git commit -m "feat: add local frame fleet and status APIs"
```

---

### Task 8: Local frame commands and routes

**Files:**
- Create: `lib/local-frame/commands.ts`
- Create: `app/api/admin/frame/actions/route.ts`
- Create: `app/api/admin/frame/actions/[commandId]/cancel/route.ts`
- Test: `tests/local-frame-commands.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/local-frame-commands.test.ts`:

```ts
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const run = vi.hoisted(() => ({ outcome: { ok: true, summary: 'done' } as { ok: boolean; summary: string } }))
vi.mock('@/lib/kiosk/remote-commands', () => ({
  executeRemoteCommand: vi.fn(async () => run.outcome),
}))

const env = process.env as Record<string, string | undefined>

beforeAll(() => {
  delete env.FRAME_MODE
  delete env.DATABASE_URL
  env.FRAME_DB_PATH = ':memory:'
  env.FRAME_DATA_DIR = '/tmp/scratchpad/local-frame-commands'
})

beforeEach(async () => {
  env.INSTANCE_ID = 'local-1'
  const { resetSqliteDb } = await import('@/lib/db/sqlite')
  resetSqliteDb()
  const { runMigrations } = await import('@/lib/db/migrate')
  await runMigrations()
})

afterEach(() => {
  delete env.INSTANCE_ID
  run.outcome = { ok: true, summary: 'done' }
})

describe('local frame commands', () => {
  it('queues, executes, records, and lists a local command', async () => {
    const { queueLocalFrameCommand, executeLocalFrameCommand } = await import('@/lib/local-frame/commands')
    const { listInstanceCommands } = await import('@/lib/console/commands-service')
    const command = await queueLocalFrameCommand('sync_now', null)
    expect(command.status).toBe('pending')
    await executeLocalFrameCommand(command.id, 'sync_now', null)
    const commands = await listInstanceCommands('local-1', 25)
    expect(commands[0]).toMatchObject({
      id: command.id,
      action: 'sync_now',
      status: 'completed',
      result: { ok: true, summary: 'done' },
    })
  })

  it('records a failed result when the command executor fails', async () => {
    run.outcome = { ok: false, summary: 'Sync failed' }
    const { queueLocalFrameCommand, executeLocalFrameCommand } = await import('@/lib/local-frame/commands')
    const { listInstanceCommands } = await import('@/lib/console/commands-service')
    const command = await queueLocalFrameCommand('app_diagnostics', { fix: false })
    await executeLocalFrameCommand(command.id, 'app_diagnostics', { fix: false })
    const [saved] = await listInstanceCommands('local-1', 25)
    expect(saved).toMatchObject({ status: 'failed', error: 'Sync failed' })
  })

  it('cancels a pending local command and refuses a running one', async () => {
    const { queueLocalFrameCommand, cancelLocalFrameCommand } = await import('@/lib/local-frame/commands')
    const { getDb } = await import('@/lib/db')
    const { getTables } = await import('@/lib/db/tables')
    const { eq } = await import('drizzle-orm')
    const pending = await queueLocalFrameCommand('sync_now', null)
    expect(await cancelLocalFrameCommand(pending.id)).toBe('cancelled')

    const running = await queueLocalFrameCommand('sync_now', null)
    await getDb().update(getTables().instanceCommands)
      .set({ status: 'running', dispatchedAt: new Date(), deliveredAt: new Date() })
      .where(eq(getTables().instanceCommands.id, running.id))
    expect(await cancelLocalFrameCommand(running.id)).toBe('not_pending')
  })

  it('validates and queues local action responses on the route', async () => {
    const { POST } = await import('@/app/api/admin/frame/actions/route')
    const res = await POST(new NextRequest('http://frame:8808/api/admin/frame/actions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'sync_now' }),
    }))
    expect(res.status).toBe(202)
    const body = await res.json()
    expect(body.command).toMatchObject({ instanceId: 'local-1', action: 'sync_now', status: 'pending' })
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/local-frame-commands.test.ts`

Expected: FAIL because local frame command modules and routes do not exist.

- [ ] **Step 3: Implement local commands and routes**

Create `lib/local-frame/commands.ts`:

```ts
import { and, eq } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { getTables } from '@/lib/db/tables'
import {
  cancelInstanceCommand,
  createInstanceCommand,
  recordCommandResult,
} from '@/lib/console/commands-service'
import type { InstanceAction, InstanceCommandRecord } from '@/lib/console/telemetry-types'
import { executeRemoteCommand } from '@/lib/kiosk/remote-commands'
import { localFrameId } from './id'

export async function queueLocalFrameCommand(
  action: InstanceAction,
  payload?: Record<string, unknown> | null,
  createdBy = 'local-admin',
): Promise<InstanceCommandRecord> {
  return createInstanceCommand({
    instanceId: localFrameId(),
    action,
    payload: payload ?? null,
    createdBy,
  })
}

async function claimLocalCommand(id: string): Promise<boolean> {
  const c = getTables().instanceCommands
  const now = new Date()
  const updated = await getDb().update(c)
    .set({ status: 'running', dispatchedAt: now, deliveredAt: now })
    .where(and(
      eq(c.id, id),
      eq(c.instanceId, localFrameId()),
      eq(c.status, 'pending'),
    ))
    .returning({ id: c.id })
  return updated.length > 0
}

export async function executeLocalFrameCommand(
  id: string,
  action: InstanceAction,
  payload?: Record<string, unknown> | null,
): Promise<void> {
  if (!(await claimLocalCommand(id))) return
  try {
    const outcome = await executeRemoteCommand({ id, action, payload: payload ?? null })
    await recordCommandResult(
      localFrameId(),
      id,
      outcome.ok ? 'completed' : 'failed',
      outcome,
      outcome.ok ? undefined : outcome.summary,
    )
  } catch (error) {
    await recordCommandResult(
      localFrameId(),
      id,
      'failed',
      undefined,
      error instanceof Error ? error.message : String(error),
    )
  }
}

export async function cancelLocalFrameCommand(commandId: string) {
  return cancelInstanceCommand(localFrameId(), commandId)
}
```

Create `app/api/admin/frame/actions/route.ts`:

```ts
import { NextRequest, NextResponse } from 'next/server'
import { listInstanceCommands } from '@/lib/console/commands-service'
import { commandActionSchema } from '@/lib/console/telemetry-types'
import { requireLocalFrame } from '@/lib/local-frame/http'
import { localFrameId } from '@/lib/local-frame/id'
import { executeLocalFrameCommand, queueLocalFrameCommand } from '@/lib/local-frame/commands'

export const dynamic = 'force-dynamic'

export async function GET() {
  const denied = requireLocalFrame()
  if (denied) return denied
  const commands = await listInstanceCommands(localFrameId(), 30)
  return NextResponse.json({ commands }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: NextRequest) {
  const denied = requireLocalFrame()
  if (denied) return denied
  const parsed = commandActionSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'invalid action' },
      { status: 400 },
    )
  }
  const command = await queueLocalFrameCommand(parsed.data.action, parsed.data.payload ?? null)
  void executeLocalFrameCommand(command.id, parsed.data.action, parsed.data.payload ?? null)
    .catch((error) => console.error('local frame command failed:', error))
  return NextResponse.json({ command }, { status: 202 })
}
```

Create `app/api/admin/frame/actions/[commandId]/cancel/route.ts`:

```ts
import { NextRequest, NextResponse } from 'next/server'
import { requireLocalFrame } from '@/lib/local-frame/http'
import { cancelLocalFrameCommand } from '@/lib/local-frame/commands'

export const dynamic = 'force-dynamic'

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ commandId: string }> },
) {
  const denied = requireLocalFrame()
  if (denied) return denied
  const { commandId } = await params
  const status = await cancelLocalFrameCommand(commandId)
  if (status === 'not_found') return NextResponse.json({ error: 'command not found' }, { status: 404 })
  if (status === 'not_pending') return NextResponse.json({ error: 'command is no longer cancellable' }, { status: 409 })
  return NextResponse.json({ ok: true })
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/local-frame-commands.test.ts tests/frame-gate.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/local-frame/commands.ts app/api/admin/frame/actions/route.ts 'app/api/admin/frame/actions/[commandId]/cancel/route.ts' tests/local-frame-commands.test.ts
git commit -m "feat: execute local frame dashboard commands"
```

---

### Task 9: Reuse dashboard components in local mode

**Files:**
- Modify: `components/editor/frame-admin/use-fleet.ts`
- Modify: `components/editor/frame-admin/frame-fleet-sidebar.tsx`
- Modify: `components/editor/frame-admin/frame-admin-dashboard.tsx`
- Modify: `components/editor/frame-admin/dashboard-tab.tsx`
- Modify: `components/editor/frame-admin/frame-dashboard-header.tsx`
- Modify: `components/editor/frame-admin-panel.tsx`
- Test: `tests/local-frame-dashboard-ui.test.tsx`

- [ ] **Step 1: Write the failing test**

Create `tests/local-frame-dashboard-ui.test.tsx`:

```tsx
// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { FrameAdminPanel } from '@/components/editor/frame-admin-panel'
import type { FleetFrameSummary, InstanceDashboardData } from '@/lib/console/telemetry-types'

function fleetFrame(): FleetFrameSummary {
  return {
    id: 'local-1', name: 'This frame', connectionState: 'online',
    lastSeenAt: new Date().toISOString(), createdAt: new Date().toISOString(), revision: 4,
    resolutionWidth: 1080, resolutionHeight: 1920,
    appStatus: 'healthy', systemStatus: 'healthy', appVersion: '0.11.0',
    updateAvailable: false, latestVersion: null, uptimeSeconds: 120,
    cpuUsagePct: 12, memoryUsagePct: 40, storageUsagePct: 55,
  }
}

function dashboardData(): InstanceDashboardData {
  return {
    instance: { id: 'local-1', createdAt: new Date().toISOString(), lastSeenAt: new Date().toISOString(), connectionState: 'online' },
    frame: {
      identifier: 'home', name: 'Home frame', revision: 4, updatedAt: new Date().toISOString(),
      resolutionWidth: 1080, resolutionHeight: 1920, screenWidthMm: null, screenHeightMm: null,
    },
    telemetry: {
      reportedAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      uptimeSeconds: 120, appUptimeSeconds: 60, appStatus: 'healthy', systemStatus: 'healthy',
      cpuUsagePct: 12, memoryUsedBytes: 800, memoryTotalBytes: 2000,
      storageUsedBytes: 3000, storageTotalBytes: 6000,
      appVersion: '0.11.0', syncStatus: 'success', syncConflictCount: 0,
      updateAvailable: false, latestVersion: null, details: {},
    },
    canvas: null,
    openConflictsCount: 0,
    recentCommands: [],
  }
}

async function flush() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(0)
  })
}

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn()
  Element.prototype.hasPointerCapture = () => false
  Element.prototype.setPointerCapture = () => {}
  Element.prototype.releasePointerCapture = () => {}
})

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('local frame dashboard reuse', () => {
  it('shows one "This frame" frame and uses local endpoints', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/admin/frame/fleet') return Response.json({ frames: [fleetFrame()] })
      if (url === '/api/admin/frame/status') return Response.json(dashboardData())
      if (url === '/api/admin/frame/actions') return Response.json({ command: { id: 'c1' } })
      return Response.json({})
    })
    globalThis.fetch = fetchMock as typeof fetch

    render(<FrameAdminPanel local />)
    await flush()

    expect(screen.getAllByRole('heading', { name: 'This frame' }).length).toBeGreaterThan(0)
    expect(screen.queryByRole('heading', { name: 'Enrolled Frames' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Frame administration tools' })).toBeNull()
    expect(fetchMock.mock.calls.some(([input]) => String(input) === '/api/admin/frame/fleet')).toBe(true)
    expect(fetchMock.mock.calls.some(([input]) => String(input) === '/api/admin/frame/status')).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: /Sync Now/i }))
    await flush()
    expect(fetchMock.mock.calls.some(([input]) => String(input) === '/api/admin/frame/actions')).toBe(true)
    const actionCall = fetchMock.mock.calls.find(([input]) => String(input) === '/api/admin/frame/actions')
    expect(JSON.parse(String(actionCall?.[1]?.body ?? '{}'))).toMatchObject({ action: 'sync_now' })
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/local-frame-dashboard-ui.test.tsx`

Expected: FAIL because `FrameAdminPanel` has no `local` prop and new modes do not exist.

- [ ] **Step 3: Implement local mode across shared dashboard components**

Modify `components/editor/frame-admin/use-fleet.ts`:

```ts
export function useFleetFrames(pollMs = 30_000, endpoint = '/api/instances/fleet') {
```

Replace fetch path and effect dependencies:

```ts
const res = await fetch(endpoint, { cache: 'no-store', credentials: 'same-origin', signal })
```

```ts
}, [load, pollMs, endpoint])
```

Modify `components/editor/frame-admin/frame-fleet-sidebar.tsx`:
- Add `mode?: 'console' | 'local'` prop to `FrameFleetSidebar`; make `onOpenView` optional.
- `FrameCard` add `local?: boolean`; use `local ? 'This frame' : frame.name` in title and aria summary.
- Render heading:
```tsx
<h2 className="truncate text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
  {mode === 'local' ? 'This frame' : 'Enrolled Frames'}
</h2>
{mode === 'console' ? (
  <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
    {state.status === 'loaded' ? `(${state.frames.length})` : '(\u2014)'}
  </span>
) : null}
```
- Wrap tools dropdown in `{mode === 'console' && onOpenView ? (...) : null}`.
- Wrap filter group + sr-only status in `{mode === 'console' && state.status === 'loaded' ? (...) : null}`.
- In list pass `local={mode === 'local'}` to `FrameCard`; local empty text maybe "This frame is not reporting yet."; no need.

Modify `components/editor/frame-admin/frame-admin-dashboard.tsx`:
- Props:
```ts
export function FrameAdminDashboard({
  onOpenView,
  selectedId: selectedIdProp,
  onSelectFrame,
  mode = 'console',
}: {
  onOpenView?: (view: FrameAdminSubView) => void
  selectedId?: string | null
  onSelectFrame?: (id: string | null) => void
  mode?: 'console' | 'local'
})
```
- `const { state, retry } = useFleetFrames(30_000, mode === 'local' ? '/api/admin/frame/fleet' : '/api/instances/fleet')`
- Pass `mode` and `onOpenView` to `FrameFleetSidebar` (onOpenView optional).
- Pass `mode={mode}` to `DashboardTab`; in local mode omit conflict resolution:
```tsx
<DashboardTab
  key={selectedId}
  instanceId={selectedId}
  mode={mode}
  onResolveConflicts={mode === 'local' ? undefined : onOpenView ? () => onOpenView('conflicts') : undefined}
/>
```
- Keep the exact `onOpenView('conflicts')` text in the source so the existing panel test still matches.
- In local mode when `frames.length === 0`, render `<FleetProblem message="This frame is not reporting yet." onRetry={retry} />`; keep `NoFrames` for console mode.

Modify `components/editor/frame-admin/dashboard-tab.tsx`:

Add `mode?: 'console' | 'local'` to `DashboardTab` props with default `'console'`, then define URLs inside the component:

```ts
  const local = mode === 'local'
  const statusUrl = local ? '/api/admin/frame/status' : `/api/instances/${instanceId}/status`
  const actionsUrl = local ? '/api/admin/frame/actions' : `/api/instances/${instanceId}/actions`
  const cancelUrl = (commandId: string) => local
    ? `/api/admin/frame/actions/${encodeURIComponent(commandId)}/cancel`
    : `/api/instances/${instanceId}/actions/${encodeURIComponent(commandId)}/cancel`
```

Use `statusUrl` in `load`, with `[statusUrl]` in its dependency list:

```ts
const res = await fetch(statusUrl, {
  signal,
  cache: 'no-store',
  credentials: 'same-origin',
})
```

Use `actionsUrl` in `dispatchAction`, with `[actionsUrl]` in its dependency list:

```ts
const res = await fetch(actionsUrl, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  credentials: 'same-origin',
  body: JSON.stringify({ action, payload }),
})
```

Replace the success toast with mode-aware wording:

```ts
if (local) {
  toast.success(`${ACTION_LABELS[action]} started on this frame`, {
    description: 'It runs locally in this management UI.',
  })
} else {
  toast.success(`${ACTION_LABELS[action]} queued`, {
    description: 'The frame will run it on its next command pickup.',
  })
}
```

Use `cancelUrl(commandId)` in `cancelCommand` and include `cancelUrl` in dependencies (or define `cancelUrl` with `useCallback` over `[local, instanceId]`). Pass the mode to the header and hide conflict resolution in local mode:

```tsx
<FrameDashboardHeader
  instance={instance}
  frame={frame}
  telemetry={telemetry}
  backControl={backControl}
  mode={mode}
/>
```

```tsx
<SyncIssueBanner
  telemetry={telemetry}
  conflictCount={conflictCount}
  onResolveConflicts={local ? undefined : onResolveConflicts}
  onClearErrors={() => void dispatchAction('clear_sync_errors')}
  clearingErrors={dispatch.clear_sync_errors === 'sending' || activeActions.has('clear_sync_errors')}
/>
```

Modify `components/editor/frame-admin/frame-dashboard-header.tsx`:

Add `mode?: 'console' | 'local'` to props and use:
```tsx
<h2 className="truncate text-lg font-semibold tracking-tight text-foreground">
  {mode === 'local' ? 'This frame' : frame?.name ?? instance.id}
</h2>
```

Modify `components/editor/frame-admin-panel.tsx`:

Add a `local` prop and short-circuit to the shared dashboard:

```tsx
export function FrameAdminPanel({ local = false }: { local?: boolean }) {
  const [view, setView] = useState<FrameAdminView>('dashboard')
  const [selectedFrameId, setSelectedFrameId] = useState<string | null>(null)

  if (local) {
    return (
      <div className="@container flex h-full min-h-0 flex-col bg-background text-foreground">
        <FrameAdminDashboard mode="local" />
      </div>
    )
  }
  // existing console implementation continues unchanged
```

Keep the existing console branch below the local branch exactly as it is.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/local-frame-dashboard-ui.test.tsx tests/frame-admin-console.test.tsx tests/frame-admin-dashboard-ui.test.tsx tests/frame-admin-panel.test.ts`

Expected: PASS. If `frame-admin-panel.test.ts` checks `FrameAdminDashboard` source strings, keep the exact `onOpenView('conflicts')` call and existing console labels unchanged.

- [ ] **Step 5: Commit**

```bash
git add components/editor/frame-admin/use-fleet.ts components/editor/frame-admin/frame-fleet-sidebar.tsx components/editor/frame-admin/frame-admin-dashboard.tsx components/editor/frame-admin/dashboard-tab.tsx components/editor/frame-admin/frame-dashboard-header.tsx components/editor/frame-admin-panel.tsx tests/local-frame-dashboard-ui.test.tsx
git commit -m "feat: reuse dashboard components for the local frame"
```

---

### Task 10: Editor local preview integration

**Files:**
- Modify: `components/editor/editor.tsx`
- Test: `tests/local-frame-preview-wiring.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/local-frame-preview-wiring.test.ts`:

```ts
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.resolve(__dirname, '..')
const editor = readFileSync(path.join(root, 'components/editor/editor.tsx'), 'utf8')
const preview = readFileSync(path.join(root, 'components/editor/preview-overlay.tsx'), 'utf8')

describe('local frame preview wiring', () => {
  it('uses the canvas output hook only for single-frame portals', () => {
    expect(editor).toContain("import { useCanvasOutput } from '@/hooks/use-canvas-output'")
    expect(editor).toContain('const localCanvas = useCanvasOutput(')
    expect(editor).toContain('singleFrame')
  })

  it('renders the status strip and swaps in the canvas preview when live', () => {
    expect(editor).toContain("import { FrameOutputStatus } from './frame-output-status'")
    expect(editor).toContain("import { CanvasOutputPreview } from '@/components/frame/canvas/canvas-output-preview'")
    expect(editor).toContain('<FrameOutputStatus')
    expect(editor).toContain('<CanvasOutputPreview')
    expect(editor).toContain('onToggleLocalEditor')
    expect(editor).toContain("localOutput.mode === 'canvas'")
  })

  it('passes the live canvas source into the preview overlay and skips the local decision request', () => {
    expect(editor).toContain('canvas={')
    expect(editor).toContain('if (!previewOpen) return')
    expect(editor).toContain('if (liveOutputActive)')
    expect(preview).toContain('canvas?: PreviewCanvas | null')
    expect(preview).toContain('<CanvasOutputPreview')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/local-frame-preview-wiring.test.ts`

Expected: FAIL because the editor has no local canvas output integration.

- [ ] **Step 3: Implement editor preview integration**

Modify `components/editor/editor.tsx` imports:

```ts
import useSWR, { mutate as mutateCache } from 'swr'
import { clockParts, resolveDisplay } from '@/lib/schedule'
import { useCanvasOutput } from '@/hooks/use-canvas-output'
import { CanvasOutputPreview } from '@/components/frame/canvas/canvas-output-preview'
import { FrameOutputStatus } from './frame-output-status'
import { fetchFrames, type Frame as DirectoryFrame } from './frame-switcher'
```

Inside `Editor`, after the editor/theme/now declarations add:

```ts
  const viewFrameId = frameId ?? 'home'
  const localCanvas = useCanvasOutput(viewFrameId, singleFrame)
  const { data: directoryFrames } = useSWR<DirectoryFrame[]>(
    singleFrame ? '/api/frames' : null,
    fetchFrames,
    { refreshInterval: 10_000, revalidateOnFocus: false },
  )
  const localDirectoryFrame = directoryFrames?.find((entry) => entry.id === 'home') ?? directoryFrames?.[0] ?? null
  const localEnrollment = localDirectoryFrame?.enrollment ?? null
  const localOutput = localDirectoryFrame?.output ?? null
  const [showLocalEditor, setShowLocalEditor] = useState(false)
  const resolvedDisplay = resolveDisplay(store, clockParts(now ?? new Date()))
  const canvasNight = localCanvas.model?.takeover?.deployment.config.nightMode === 'inherit'
    ? (resolvedDisplay.night ? store.schedule.night : null)
    : null
  const liveOutputActive = Boolean(
    singleFrame &&
    localCanvas.model &&
    (localOutput
      ? localOutput.mode === 'canvas' || localOutput.mode === 'identify'
      : Boolean(
          localCanvas.model.identify ||
          (localCanvas.model.takeover && localCanvas.syncedNow() >= localCanvas.model.takeover.deployment.effectiveAt),
        )),
  )

  useEffect(() => {
    if (!liveOutputActive) setShowLocalEditor(false)
  }, [liveOutputActive])
```

Modify the preview effect to skip local decisions while canvas output is active and depend on `liveOutputActive`:

```ts
  useEffect(() => {
    if (!previewOpen) return
    if (liveOutputActive) {
      setPreviewDecision(null)
      return
    }
    setPreviewDecision(null)
    let cancelled = false
    ;(async () => {
      try {
        const nowRes = await fetch('/api/display/preview?frame=home')
        if (!nowRes.ok) return
        const { frameLocalNow } = (await nowRes.json()) as { frameLocalNow?: string }
        const res = await fetch('/api/display/preview?frame=home', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            dateTime: frameLocalNow ?? formatLocalInputValue(new Date()),
            selection: 'notification',
          }),
        })
        if (!res.ok) return
        const data = (await res.json()) as { decision?: DisplayDecision }
        if (!cancelled) setPreviewDecision(data.decision ?? null)
      } catch {
        if (!cancelled) setPreviewDecision(null)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [previewOpen, liveOutputActive])
```

In the `<main>` canvas area, add the status strip and conditional canvas surface before `<EditorDrawer>`:

```tsx
            <h1 className="sr-only">Lockscreen layout editor</h1>
            {singleFrame ? (
              <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-center p-2">
                <div className="pointer-events-auto max-w-[calc(100%-1rem)]">
                  <FrameOutputStatus
                    enrollment={localEnrollment}
                    output={localOutput}
                    nowMs={now?.getTime() ?? Date.now()}
                    canvasError={localCanvas.error}
                    loading={localCanvas.loading}
                    liveOutputActive={liveOutputActive}
                    editingLocal={showLocalEditor}
                    onToggleLocalEditor={() => setShowLocalEditor((value) => !value)}
                  />
                </div>
              </div>
            ) : null}
            {liveOutputActive && !showLocalEditor && localCanvas.model ? (
              <div className="h-full w-full">
                <CanvasOutputPreview
                  model={localCanvas.model}
                  clock={localCanvas.clock}
                  syncedNow={localCanvas.syncedNow}
                  night={canvasNight}
                  frameId={viewFrameId}
                />
              </div>
            ) : (
              <Canvas
                editor={editor}
                weather={weather}
                now={now}
                album={layoutAlbum}
                night={store.schedule.night}
                nightPreview={nightPreview}
                overlay={overlay}
                onOverlayChange={setOverlay}
                onToggleNight={() => setNightPreview((value) => !value)}
                onDrop={addItem}
              />
            )}
```

Pass the canvas source into `PreviewOverlay`:

```tsx
      {previewOpen && (
        <PreviewOverlay
          name={state.name}
          widgets={state.widgets}
          settings={state.settings}
          weather={weather}
          now={now}
          album={layoutAlbum}
          night={nightPreview ? store.schedule.night : null}
          decision={previewDecision}
          canvas={liveOutputActive && localCanvas.model ? {
            model: localCanvas.model,
            clock: localCanvas.clock,
            syncedNow: localCanvas.syncedNow,
            night: canvasNight,
            frameId: viewFrameId,
            title: localOutput?.canvasName ? `Canvas ${localOutput.canvasName}` : 'Canvas',
            detail: [
              localOutput?.albumName ? `Album ${localOutput.albumName}` : null,
              localOutput?.marker != null ? `Slot ${localOutput.marker} of ${localOutput.count ?? localOutput.marker}` : null,
            ].filter(Boolean).join(' · ') || undefined,
          } : null}
          onClose={() => setPreviewOpen(false)}
        />
      )}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/local-frame-preview-wiring.test.ts tests/editor-shell.test.ts tests/editor-visual-consistency.test.ts tests/frame-admin-panel.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add components/editor/editor.tsx tests/local-frame-preview-wiring.test.ts
git commit -m "feat: show live canvas output in the local editor"
```

---

### Task 11: Local "This frame" rail and drawer entry

**Files:**
- Modify: `components/editor/editor.tsx`
- Modify: `tests/editor-shell.test.ts`
- Modify: `tests/editor-visual-consistency.test.ts` if its source assertions change
- Test: `tests/local-frame-dashboard-rail.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `tests/local-frame-dashboard-rail.test.ts`:

```ts
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.resolve(__dirname, '..')
const editor = readFileSync(path.join(root, 'components/editor/editor.tsx'), 'utf8')

describe('local frame dashboard rail entry', () => {
  it('shows a This frame rail entry on single-frame instances', () => {
    expect(editor).toContain("singleFrame ? 'This frame' : 'Frames'")
    expect(editor).toContain("singleFrame ? 'This frame' : 'Frame administration'")
    expect(editor).toContain('activeDrawer === \'frames\'')
    expect(editor).toContain('(canManageFrames || singleFrame)')
  })

  it('mounts the local frame admin panel with its local prop', () => {
    expect(editor).toContain('<FrameAdminPanel local={singleFrame} />')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/local-frame-dashboard-rail.test.ts`

Expected: FAIL because the editor still gates the Frames rail only on `canManageFrames`.

- [ ] **Step 3: Implement the local rail entry**

Modify `components/editor/editor.tsx`:

Change the Frames rail condition and label:

```tsx
            {(canManageFrames || singleFrame) && (
              <IconButton
                label={singleFrame ? 'This frame' : 'Frames'}
                active={activeDrawer === 'frames'}
                aria-expanded={activeDrawer === 'frames'}
                aria-controls="editor-drawer"
                onClick={(event) => toggleDrawer('frames', event.currentTarget)}
              >
                <Frame aria-hidden />
              </IconButton>
            )}
```

Update `drawerTitle`:

```ts
  const drawerTitle =
    activeDrawer === 'widgets'
      ? 'Widgets'
      : activeDrawer === 'frames'
        ? singleFrame ? 'This frame' : 'Frame administration'
        : activeDrawer === 'canvas' ? 'Canvas'
          : activeDrawer === 'properties' ? 'Properties'
            : PANELS.find((panel) => panel.id === activeDrawer)?.label ?? 'Editor panel'
```

Update the drawer content:

```tsx
                {activeDrawer === 'frames' && (canManageFrames || singleFrame) && (
                  <FrameAdminPanel local={singleFrame} />
                )}
```

Update `tests/editor-shell.test.ts` where it asserts the old Frames rail condition and title:

```ts
  it('renders the Frames rail entry for users who can manage frames or the local frame', () => {
    expect(editorSource).toMatch(
      /\{\(canManageFrames \|\| singleFrame\) && \(\s*<IconButton[\s\S]*?label=\{singleFrame \? 'This frame' : 'Frames'\}[\s\S]*?aria-expanded=\{activeDrawer === 'frames'\}[\s\S]*?aria-controls="editor-drawer"[\s\S]*?toggleDrawer\('frames', event\.currentTarget\)/,
    )
    expect(editorSource).toContain('<Frame aria-hidden />')
    expect(editorSource).toContain("singleFrame ? 'This frame' : 'Frame administration'")
  })
```

Update `tests/editor-shell.test.ts` and `tests/frame-admin-panel.test.ts` strings that previously expected `{canManageFrames && activeDrawer === 'frames' && <FrameAdminPanel />}` to expect the new conditional and `local={singleFrame}`. Update `tests/editor-visual-consistency.test.ts` only if its exact source regex fails after the change.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/local-frame-dashboard-rail.test.ts tests/editor-shell.test.ts tests/frame-admin-panel.test.ts tests/editor-visual-consistency.test.ts tests/canvas-admin-shell.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add components/editor/editor.tsx tests/local-frame-dashboard-rail.test.ts tests/editor-shell.test.ts tests/frame-admin-panel.test.ts tests/editor-visual-consistency.test.ts
git commit -m "feat: add local This frame dashboard drawer entry"
```

---

### Task 12: Docs, full checks, and after evidence

**Files:**
- Modify: `README.md`
- Modify: `docs/operations.md`
- Modify: `docs/kiosk-cli.md`
- Create: `docs/evidence/local-frame-output-preview/after-display.png`
- Create: `docs/evidence/local-frame-output-preview/after-portal.png`
- Create: `docs/evidence/local-frame-output-preview/after-preview.png`
- Create: `docs/evidence/local-frame-output-preview/after-dashboard.png`

- [ ] **Step 1: Update documentation**

In `README.md` under Frame management, add:

```md
On the frame's own management UI, the portal reports enrollment, sync state, and
whether the screen is showing the local layout or a canvas from the console.
The Preview overlay matches the display, and the "This frame" rail entry opens
a local health and operations dashboard backed by local telemetry and sync
state. Local actions run on the frame itself and are recorded in the local
command history.
```

In `docs/operations.md` under Multi-frame canvas or Console admin, add:

```md
- The frame management UI on `:8808` shows enrollment, the active canvas or local layout, and a "This frame" dashboard. Its preview uses the same renderer as the display and never reports canvas framing to the console.
- Local dashboard actions validate the same action payloads as the console, execute through the frame's local command executor, and record history in the local SQLite `instance_commands` table. Conflict resolution remains on the console.
```

In `docs/kiosk-cli.md` under "Two ports on a frame", add:

```md
The management port also serves the frame's own "This frame" dashboard. It
shows local telemetry, sync state, canvas state, and recent local commands. It
does not expose console fleet administration, enrollment codes, conflict
resolution, or the hosted console command queue.
```

- [ ] **Step 2: Capture after evidence**

Restart the dev server with the same SQLite seed and environment from Task 0 after the implementation is complete, then capture:

- `http://localhost:3100/frame/home` as `after-display.png`.
- `http://localhost:8808/` with the local portal open; verify the status strip names enrollment and canvas output, and the main surface matches the display. Save as `after-portal.png`.
- Open the Preview overlay on the local portal; verify it shows the canvas source and content. Save as `after-preview.png`.
- Open the "This frame" rail entry; verify one "This frame" card, telemetry, sync state, canvas state, actions, and command history. Save as `after-dashboard.png`.

Also verify the local layout is still editable by clicking "Edit local layout" under the live canvas.

- [ ] **Step 3: Run the repository checks**

Run:

```bash
npx tsc --noEmit
npx vitest run tests/frame-output.test.ts tests/frame-output-api.test.ts tests/canvas-output-preview.test.tsx tests/frame-output-status.test.tsx tests/preview-overlay.test.tsx tests/frame-switcher.test.ts tests/local-frame-service.test.ts tests/local-frame-routes.test.ts tests/local-frame-commands.test.ts tests/local-frame-dashboard-ui.test.tsx tests/local-frame-preview-wiring.test.ts tests/local-frame-dashboard-rail.test.ts tests/editor-shell.test.ts tests/editor-visual-consistency.test.ts tests/frame-admin-panel.test.ts tests/frame-admin-console.test.tsx tests/frame-admin-dashboard-ui.test.tsx tests/canvas-admin-shell.test.ts tests/canvas-display.test.ts tests/frame-gate.test.ts
npx vitest run
pnpm build
```

Expected: type check, targeted suites, full Vitest suite, and build pass. If the two Postgres-backed suites fail because no local Postgres is available, record that exact output in the PR evidence as an environment limitation and confirm no unrelated failures.

- [ ] **Step 4: Commit docs and evidence**

```bash
git add README.md docs/operations.md docs/kiosk-cli.md docs/evidence/local-frame-output-preview
git commit -m "docs: document local frame preview and dashboard"
```

---

## Self-Review

**Spec coverage:**
- Output summary service: Task 1.
- Enrollment summary and `/api/frames` additions: Task 2.
- Canvas preview with display renderer, measured viewport, and no reports: Task 3.
- Status strip: Task 4.
- Canvas-aware Preview overlay: Task 5.
- Frame directory enrollment and output metadata: Task 6.
- Local fleet/status API and local data sources: Task 7.
- Local commands and actions: Task 8.
- Shared dashboard components in local mode: Task 9.
- Local editor preview integration and toggle: Task 10.
- Local "This frame" rail entry: Task 11.
- Docs, evidence, and checks: Task 12, plus Task 0 baseline evidence.

**Placeholder scan:** No TBD, TODO, or unspecified implementation steps remain.

**Type consistency:** `FrameOutputSummary`, `LocalFrameEnrollmentSummary`, `FrameOutputMode`, `PreviewCanvas`, `CanvasSnapshot`, `FrameOutputStatus`, `CanvasOutputPreview`, `requireLocalFrame`, `localFrameId`, `buildLocalFleetSummary`, `buildLocalDashboard`, `queueLocalFrameCommand`, `executeLocalFrameCommand`, and `cancelLocalFrameCommand` are named consistently across tasks.

## Execution Handoff

Plan complete and saved to `docs/superpowers/plans/2026-12-29-local-frame-output-preview-and-dashboard.md`.

Two execution options:

1. **Subagent-Driven (recommended)** - Dispatch a fresh subagent per task, review between tasks, fast iteration.
2. **Inline Execution** - Execute tasks in this session with checkpoints.

Which approach?