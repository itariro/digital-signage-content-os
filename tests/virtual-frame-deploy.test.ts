import { beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { deployCanvas, getCanvasStatus, releaseCanvas } from '@/lib/canvas/service'
import { resolveGeometry } from '@/lib/canvas/geometry'

vi.hoisted(() => {
  const env = process.env as Record<string, string | undefined>
  delete env.FRAME_MODE
  delete env.DATABASE_URL
  delete env.INSTANCE_ID
  env.FRAME_DB_PATH = ':memory:'
  env.FRAME_DATA_DIR = '/tmp/scratchpad/virtual-frame-deploy'
})

async function freshDb() {
  const { resetSqliteDb } = await import('@/lib/db/sqlite')
  resetSqliteDb()
  const { resetStoreCache } = await import('@/lib/store')
  resetStoreCache()
  const { runMigrations } = await import('@/lib/db/migrate')
  await runMigrations()
}

type SeedMember = { id: string; type: 'physical' | 'virtual' }

async function seed(options: {
  members: SeedMember[]
  gridColumns?: number
  explicitCells?: boolean
  cells?: { row: number; col: number }[]
}) {
  const { getDb } = await import('@/lib/db')
  const { getTables } = await import('@/lib/db/tables')
  const { ensureCanvasLibrary } = await import('@/lib/canvas/library')
  const { defaultSlideshow } = await import('@/lib/albums')
  const { emptySyncTestScene } = await import('@/lib/canvas/defaults')
  const store = await ensureCanvasLibrary()
  const now = new Date()
  const nowIso = now.toISOString()
  const albumId = nanoid(8)
  const layoutId = nanoid(8)
  const db = getDb()
  const tables = getTables()

  for (const member of options.members) {
    if (member.type === 'physical') {
      await db.insert(tables.instances).values({ id: member.id, createdAt: now, lastSeenAt: now })
    }
    await db.insert(tables.frameDocuments).values({
      id: nanoid(10),
      identifier: member.id,
      name: `Frame ${member.id}`,
      data: {
        activeId: null,
        layouts: [],
        presets: [],
        customFonts: [],
        schedule: { enabled: false, rules: [], night: { enabled: false } },
        albums: [],
        experiences: { enabled: false, rules: [], settings: { schoolHolidays: [] } },
      },
      createdAt: now,
      updatedAt: now,
    })
  }

  store.albums.push({
    id: albumId,
    name: 'Canvas album',
    theme: 'canvas',
    items: [],
    scenes: [emptySyncTestScene(nanoid(8))],
    slideshow: defaultSlideshow('canvas'),
    createdAt: nowIso,
    updatedAt: nowIso,
  })
  const slots = options.members.map((member, index) => {
    const cell = options.explicitCells
      ? options.cells?.[index] ?? {
          row: Math.floor(index / (options.gridColumns ?? options.members.length)),
          col: index % (options.gridColumns ?? options.members.length),
        }
      : undefined
    return {
      id: `s${index + 1}`,
      frameId: member.id,
      offset: { x: 0, y: 0 },
      scale: 1,
      ...(cell ? { cell } : {}),
    }
  })
  store.layouts.push({
    id: layoutId,
    name: 'Test wall',
    kind: 'canvas',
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
      albumId,
    },
    canvas: {
      arrangement: 'grid',
      gridColumns: options.gridColumns ?? Math.max(1, options.members.length),
      gap: 0,
      align: 'start',
      slots,
      background: '#000000',
      markers: 'identify',
      notifications: 'suppress',
      nightMode: 'inherit',
      maxFps: 30,
    } as import('@/lib/types').CanvasConfig,
    createdAt: nowIso,
    updatedAt: nowIso,
  })
  await db
    .update(tables.frameDocuments)
    .set({ data: store })
    .where(eq(tables.frameDocuments.identifier, 'canvas-library'))
  return { layoutId, albumId }
}

async function seedTelemetry(instanceId: string, appVersion: string) {
  const { getDb } = await import('@/lib/db')
  const { getTables } = await import('@/lib/db/tables')
  const now = new Date()
  await getDb().insert(getTables().instanceTelemetry).values({
    instanceId,
    reportedAt: now,
    updatedAt: now,
    appVersion,
  })
}

describe('virtual frame canvas members', () => {
  beforeEach(freshDb)

  it('refuses a virtual frame until a screen opens its URL', async () => {
    const { layoutId } = await seed({
      members: [
        { id: 'fa', type: 'physical' },
        { id: 'vf', type: 'virtual' },
      ],
    })
    const withoutPresence = await deployCanvas({ layoutId, actor: 'op' })
    expect(withoutPresence.ok).toBe(false)
    if (withoutPresence.ok) return
    expect(withoutPresence.code).toBe('E_UNKNOWN_FRAME')
    expect(withoutPresence.details).toMatchObject({ frameId: 'vf', reason: 'virtual-not-present' })

    const { recordDisplayPresence } = await import('@/lib/display-presence')
    await recordDisplayPresence('vf', { nowMs: Date.now(), userAgent: 'Virtual screen' })
    const deployed = await deployCanvas({ layoutId, actor: 'op' })
    expect(deployed.ok).toBe(true)
    if (!deployed.ok) return
    expect(deployed.members.map((member) => member.frameId)).toEqual(['fa', 'vf'])

    const { getCanvasState } = await import('@/lib/canvas/state-store')
    const virtualRow = await getCanvasState('vf')
    expect(virtualRow?.data.pending?.canvasId).toBe(layoutId)
    expect(virtualRow?.data.pending?.slotId).toBe('s2')

    const released = await releaseCanvas({ layoutId, actor: 'op' })
    expect(released.ok).toBe(true)
    const cleared = await getCanvasState('vf')
    expect(cleared?.data.pending).toBeNull()
    expect(cleared?.data.active).toBeNull()
  })

  it('marks a virtual frame Unverified until a real report arrives', async () => {
    const { layoutId } = await seed({
      members: [
        { id: 'fa', type: 'physical' },
        { id: 'vf', type: 'virtual' },
      ],
    })
    const { recordDisplayPresence } = await import('@/lib/display-presence')
    await recordDisplayPresence('vf', { nowMs: Date.now() })
    const deployed = await deployCanvas({ layoutId, actor: 'op' })
    expect(deployed.ok).toBe(true)

    const before = await getCanvasStatus({ layoutId })
    const virtualBefore = before.find((row) => row.frameId === 'vf')
    expect(virtualBefore?.isVirtual).toBe(true)
    expect(virtualBefore?.syncQuality).toBe('Unverified')
    expect(virtualBefore?.reportedAtMs).toBeNull()
    expect(before.find((row) => row.frameId === 'fa')?.syncQuality).toBe('Verified')

    const { getCanvasState, recordCanvasReport } = await import('@/lib/canvas/state-store')
    const row = await getCanvasState('vf')
    await recordCanvasReport(
      'vf',
      {
        appliedRevision: row?.revision ?? null,
        clockOffsetMs: 12,
        clockUncertaintyMs: 8,
        viewportW: 1080,
        viewportH: 1920,
        fpsAvg: 30,
      },
      Date.now(),
    )
    const after = await getCanvasStatus({ layoutId })
    const virtualAfter = after.find((entry) => entry.frameId === 'vf')
    expect(virtualAfter?.syncQuality).toBe('Verified')
    expect(virtualAfter?.reportedAtMs).not.toBeNull()
    expect(virtualAfter?.reportedRevision).toBe(row?.revision)
    expect(virtualAfter?.viewportW).toBe(1080)
  })

  it('blocks extended walls on older devices and allows v0.13.1', async () => {
    const { layoutId } = await seed({
      members: [
        { id: 'fa', type: 'physical' },
        { id: 'fb', type: 'physical' },
      ],
      gridColumns: 2,
      explicitCells: true,
      cells: [
        { row: 0, col: 0 },
        { row: 0, col: 1 },
      ],
    })
    await seedTelemetry('fa', '0.13.0')
    const blocked = await deployCanvas({ layoutId, actor: 'op' })
    expect(blocked.ok).toBe(false)
    if (blocked.ok) return
    expect(blocked.code).toBe('E_DEVICE_OLDER')
    expect(blocked.details).toMatchObject({
      frameId: 'fa',
      appVersion: '0.13.0',
      requiredVersion: '0.13.1',
    })

    const { getDb } = await import('@/lib/db')
    const { getTables } = await import('@/lib/db/tables')
    await getDb()
      .update(getTables().instanceTelemetry)
      .set({ appVersion: '0.13.1' })
      .where(eq(getTables().instanceTelemetry.instanceId, 'fa'))
    const allowed = await deployCanvas({ layoutId, actor: 'op' })
    expect(allowed.ok).toBe(true)
  })

  it('deploys and releases a mixed 2x4 physical and virtual wall', async () => {
    const members: SeedMember[] = [
      { id: 'p1', type: 'physical' },
      { id: 'p2', type: 'physical' },
      { id: 'p3', type: 'physical' },
      { id: 'p4', type: 'physical' },
      { id: 'v1', type: 'virtual' },
      { id: 'v2', type: 'virtual' },
      { id: 'v3', type: 'virtual' },
      { id: 'v4', type: 'virtual' },
    ]
    const { layoutId } = await seed({ members, gridColumns: 4 })
    const { recordDisplayPresence } = await import('@/lib/display-presence')
    for (const member of members.filter((entry) => entry.type === 'virtual')) {
      await recordDisplayPresence(member.id, { nowMs: Date.now() })
    }
    const deployed = await deployCanvas({ layoutId, actor: 'op' })
    expect(deployed.ok).toBe(true)
    if (!deployed.ok) return
    expect(deployed.members).toHaveLength(8)
    expect(deployed.members.map((member) => member.marker)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])

    const { getCanvasState } = await import('@/lib/canvas/state-store')
    for (const member of members) {
      expect((await getCanvasState(member.id))?.data.pending?.canvasId).toBe(layoutId)
    }
    const released = await releaseCanvas({ layoutId, actor: 'op' })
    expect(released.ok).toBe(true)
    if (!released.ok) return
    expect(released.members).toHaveLength(8)
    for (const member of members) {
      const state = await getCanvasState(member.id)
      expect(state?.data.pending).toBeNull()
    }
  })

  it('resolves, deploys and releases an 8x8 (64-slot) wall', async () => {
    const members: SeedMember[] = Array.from({ length: 64 }, (_, index) => ({
      id: `f${index}`,
      type: 'physical',
    }))
    const { layoutId, albumId } = await seed({ members, gridColumns: 8 })
    const { store } = await (async () => {
      const { readStore } = await import('@/lib/store')
      return { store: await readStore('canvas-library') }
    })()
    const layout = store?.layouts.find((entry) => entry.id === layoutId)
    expect(layout?.canvas).toBeDefined()
    if (!layout?.canvas) return
    expect(albumId).toBeTruthy()
    const geometry = resolveGeometry(layout.canvas)
    expect(geometry.slots).toHaveLength(64)
    expect(geometry.slots.map((slot) => slot.marker)).toEqual(
      Array.from({ length: 64 }, (_, index) => index + 1),
    )
    expect(new Set(geometry.slots.map((slot) => slot.marker)).size).toBe(64)
    expect(geometry.width).toBe(8 * 1080)
    expect(geometry.height).toBe(8 * 1920)

    const started = performance.now()
    const deployed = await deployCanvas({ layoutId, actor: 'op' })
    expect(deployed.ok).toBe(true)
    if (!deployed.ok) return
    expect(deployed.members).toHaveLength(64)
    expect(deployed.members.map((member) => member.marker)).toEqual(
      Array.from({ length: 64 }, (_, index) => index + 1),
    )
    const statuses = await getCanvasStatus({ layoutId })
    expect(statuses).toHaveLength(64)
    expect(statuses.every((row) => row.syncQuality === 'Verified')).toBe(true)
    const released = await releaseCanvas({ layoutId, actor: 'op' })
    expect(released.ok).toBe(true)
    if (!released.ok) return
    expect(released.members).toHaveLength(64)
    const elapsedMs = performance.now() - started
    expect(elapsedMs).toBeLessThan(15_000)
  })
})
