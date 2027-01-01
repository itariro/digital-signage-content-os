import { beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { CanvasScene } from '@/lib/types'

vi.hoisted(() => {
  const env = process.env as Record<string, string | undefined>
  delete env.FRAME_MODE
  delete env.DATABASE_URL
  delete env.INSTANCE_ID
  env.FRAME_DB_PATH = ':memory:'
  env.FRAME_DATA_DIR = '/tmp/scratchpad/frames-wall-badge'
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
  activeId: null,
  layouts: [],
  albums: [],
  presets: [],
  customFonts: [],
  schedule: { enabled: false, rules: [], night: { enabled: false, start: '22:00', end: '06:00', brightness: 50, warmth: 0, hideSeconds: false } },
  experiences: { enabled: false, rules: [], settings: { schoolHolidays: [] } },
}

const scene = (): CanvasScene => ({
  id: nanoid(8),
  name: 'Sync',
  enabled: true,
  durationSec: 30,
  seed: 1,
  type: 'sync-test',
  config: { periodSec: 4, showGrid: true, showBezels: true },
})

async function seedDeployment(options: { effectiveAtOffsetMs: number; releaseAtOffsetMs: number | null }) {
  const { getDb } = await import('@/lib/db')
  const { getTables } = await import('@/lib/db/tables')
  const { defaultSlideshow } = await import('@/lib/albums')
  const { ensureCanvasLibrary } = await import('@/lib/canvas/library')
  await ensureCanvasLibrary()
  const db = getDb()
  const tables = getTables()
  const now = new Date()
  const nowMs = now.getTime()
  await db.insert(tables.instances).values({ id: 'fa', createdAt: now, lastSeenAt: now })
  await db.insert(tables.frameDocuments).values({
    id: nanoid(10),
    identifier: 'fa',
    name: 'Frame A',
    data: structuredClone(baseStore),
    createdAt: now,
    updatedAt: now,
  })
  const sceneValue = scene()
  const album = {
    id: 'album-1',
    name: 'Canvas album',
    theme: 'canvas' as const,
    items: [],
    scenes: [sceneValue],
    slideshow: defaultSlideshow('canvas'),
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  }
  const config = {
    arrangement: 'row' as const,
    gap: 0,
    align: 'center' as const,
    slots: [{ id: 's1', frameId: 'fa', offset: { x: 0, y: 0 }, scale: 1 }],
    background: '#000000',
    markers: 'identify' as const,
    notifications: 'suppress' as const,
    nightMode: 'inherit' as const,
    maxFps: 30 as const,
  }
  const layout = {
    id: 'wall-1',
    name: 'Original wall',
    kind: 'canvas' as const,
    canvas: config,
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
      albumId: album.id,
    },
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  }
  await db
    .update(tables.frameDocuments)
    .set({ data: { ...baseStore, layouts: [layout], albums: [album] } })
    .where(eq(tables.frameDocuments.identifier, 'canvas-library'))
  const { resetStoreCache } = await import('@/lib/store')
  resetStoreCache()
  const { putCanvasState } = await import('@/lib/canvas/state-store')
  const effectiveAt = nowMs + options.effectiveAtOffsetMs
  const releaseAt = options.releaseAtOffsetMs === null ? null : nowMs + options.releaseAtOffsetMs
  await putCanvasState('fa', {
    v: 1,
    active: null,
    pending: {
      canvasId: layout.id,
      name: layout.name,
      revision: 1,
      effectiveAt,
      releaseAt,
      slotId: 's1',
      config,
      album: { id: album.id, name: album.name, scenes: [sceneValue], order: 'sequence', crossfadeMs: 400 },
    },
    identify: null,
  })
}

async function getFrames() {
  const { GET } = await import('@/app/api/frames/route')
  const response = await GET()
  return (await response.json()) as Array<{ id: string; wall: { id: string; name: string; state: string; row: number; col: number } | null }>
}

describe('GET /api/frames wall badges', () => {
  beforeEach(freshDb)

  it('uses the deployed snapshot instead of draft slot edits', async () => {
    await seedDeployment({ effectiveAtOffsetMs: 60_000, releaseAtOffsetMs: null })
    const { mutateStore } = await import('@/lib/store')
    const { CANVAS_LIBRARY_ID } = await import('@/lib/canvas/library')
    await mutateStore((store) => {
      const layout = store.layouts.find((entry) => entry.id === 'wall-1')
      if (!layout?.canvas) return
      layout.name = 'Renamed draft wall'
      layout.canvas.slots = [
        { id: 's1', frameId: 'other', offset: { x: 0, y: 0 }, scale: 1 },
        { id: 's2', frameId: 'fa', offset: { x: 0, y: 0 }, scale: 1 },
      ]
    }, CANVAS_LIBRARY_ID)
    const frames = await getFrames()
    const frame = frames.find((entry) => entry.id === 'fa')
    expect(frame?.wall).toEqual({
      id: 'wall-1',
      name: 'Original wall',
      state: 'scheduled',
      row: 1,
      col: 1,
    })
  })

  it('turns live when the pending deployment reaches effectiveAt', async () => {
    await seedDeployment({ effectiveAtOffsetMs: -60_000, releaseAtOffsetMs: null })
    const frames = await getFrames()
    expect(frames.find((entry) => entry.id === 'fa')?.wall?.state).toBe('live')
  })

  it('stops reporting scheduled after a timed release and falls back to draft membership', async () => {
    await seedDeployment({ effectiveAtOffsetMs: -60_000, releaseAtOffsetMs: -1_000 })
    const frames = await getFrames()
    const frame = frames.find((entry) => entry.id === 'fa')
    expect(frame?.wall?.state).toBe('draft')
  })

  it('computes grid positions through resolveGridCells', async () => {
    await seedDeployment({ effectiveAtOffsetMs: 60_000, releaseAtOffsetMs: null })
    const { getDb } = await import('@/lib/db')
    const { getTables } = await import('@/lib/db/tables')
    const { getCanvasState, putCanvasState } = await import('@/lib/canvas/state-store')
    const state = await getCanvasState('fa')
    if (!state?.data.pending) throw new Error('Expected a seeded pending deployment')
    await putCanvasState('fa', {
      ...state.data,
      pending: {
        ...state.data.pending,
        config: {
          ...state.data.pending.config,
          arrangement: 'grid',
          gridColumns: 2,
          slots: [
            { id: 's1', frameId: 'fa', offset: { x: 0, y: 0 }, scale: 1, cell: { row: 1, col: 1 } },
          ],
        },
      },
    })
    const frames = await getFrames()
    expect(frames.find((entry) => entry.id === 'fa')?.wall).toMatchObject({ row: 2, col: 2 })
    expect(await getDb().select().from(getTables().frameDocuments).where(eq(getTables().frameDocuments.identifier, 'fa'))).toHaveLength(1)
  })
})
