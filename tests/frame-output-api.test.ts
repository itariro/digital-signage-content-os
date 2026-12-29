import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/weather', () => ({ fetchWeather: vi.fn().mockResolvedValue(undefined) }))

const env = process.env as Record<string, string | undefined>

beforeAll(() => {
  delete env.FRAME_MODE
  delete env.DATABASE_URL
  env.FRAME_DB_PATH = ':memory:'
  env.FRAME_DATA_DIR = '/tmp/scratchpad/frame-output-api'
})

afterEach(async () => {
  const { resetClockSamples } = await import('@/lib/canvas/clock-service')
  resetClockSamples()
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

async function seed(data: unknown = baseStore) {
  const { getDb } = await import('@/lib/db')
  const { getTables } = await import('@/lib/db/tables')
  const { nanoid } = await import('nanoid')
  const db = getDb()
  const t = getTables()
  const now = new Date()
  await db.insert(t.frameDocuments).values({
    id: nanoid(10), identifier: 'home', name: 'Home frame', data,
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

  it('treats a malformed stored canvas state as local output instead of failing the list', async () => {
    await freshDb()
    await seed()
    env.INSTANCE_ID = 'inst-local'
    const { getDb } = await import('@/lib/db')
    const { getTables } = await import('@/lib/db/tables')
    await getDb().insert(getTables().canvasState).values({
      instanceId: 'inst-local',
      revision: 3,
      data: { v: 1, active: { canvasId: 'broken', config: { slots: null } }, pending: null, identify: null } as never,
      updatedAt: new Date(),
    })
    const { GET } = await import('@/app/api/frames/route')
    const res = await GET()
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body[0].output).toMatchObject({ mode: 'local', layoutId: 'layout-1' })
  })

  it('resolves the local schedule with local wall time, not the console clock offset', async () => {
    const now = new Date()
    const localMinutes = now.getHours() * 60 + now.getMinutes()
    const pad = (value: number) => String(value).padStart(2, '0')
    const clock = (minutes: number) => {
      const wrapped = ((minutes % 1440) + 1440) % 1440
      return `${pad(Math.floor(wrapped / 60))}:${pad(wrapped % 60)}`
    }
    const scheduledStore = {
      ...baseStore,
      layouts: [
        ...baseStore.layouts,
        { ...baseStore.layouts[0], id: 'layout-2', name: 'Scheduled Layout' },
      ],
      schedule: {
        enabled: true,
        rules: [{
          id: 's1',
          layoutId: 'layout-2',
          start: clock(localMinutes - 60),
          end: clock(localMinutes + 60),
          days: [0, 1, 2, 3, 4, 5, 6],
        }],
        night: { enabled: false, start: '22:00', end: '06:00', brightness: 50, warmth: 0, hideSeconds: false },
      },
      experiences: {
        ...baseStore.experiences,
        settings: {
          schoolHolidays: [],
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        },
      },
    }
    await freshDb()
    await seed(scheduledStore)
    env.INSTANCE_ID = 'inst-local'
    const { recordClockSample } = await import('@/lib/canvas/clock-service')
    recordClockSample({ at: Date.now(), rttMs: 10, offsetMs: 6 * 60 * 60_000 })
    const { GET } = await import('@/app/api/frames/route')
    const res = await GET()
    const body = await res.json()
    expect(body[0].output).toMatchObject({
      mode: 'local',
      layoutId: 'layout-2',
      layoutName: 'Scheduled Layout',
    })
    // Top-level layout fields stay on the configured fallback so PATCH and the
    // selector edit the same value.
    expect(body[0]).toMatchObject({
      layoutId: 'layout-1',
      layoutName: 'Local Layout',
    })
  })

  it('reports the same Experience layout the display decision picks from history', async () => {
    const experienceStore = {
      ...baseStore,
      activeId: 'layout-1',
      layouts: [
        {
          ...baseStore.layouts[0],
          id: 'layout-1',
          name: 'Morning',
          settings: { ...baseStore.layouts[0].settings, albumId: 'album-1' },
        },
        {
          ...baseStore.layouts[0],
          id: 'layout-2',
          name: 'Evening',
          settings: { ...baseStore.layouts[0].settings, albumId: 'album-2' },
        },
      ],
      albums: [
        { id: 'album-1', name: 'Morning Album' },
        { id: 'album-2', name: 'Evening Album' },
      ],
      experiences: {
        enabled: true,
        rules: [
          {
            id: 'rule-morning',
            name: 'Morning rule',
            enabled: true,
            priority: 100,
            when: { days: ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] },
            then: { layoutId: 'layout-1', state: 'action', score: 0, durationMs: 0 },
          },
          {
            id: 'rule-evening',
            name: 'Evening rule',
            enabled: true,
            priority: 90,
            when: { days: ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] },
            then: { layoutId: 'layout-2', state: 'action', score: 0, durationMs: 0 },
          },
        ],
        settings: { schoolHolidays: [], timezone: 'UTC' },
      },
    }
    await freshDb()
    await seed(experienceStore)
    const { getDb } = await import('@/lib/db')
    const { getTables } = await import('@/lib/db/tables')
    await getDb().insert(getTables().displayHistory).values({
      frameId: 'home',
      decisionId: 'previous-decision',
      ruleId: 'rule-morning',
      layoutId: 'layout-1',
      shownAt: new Date(),
      score: 140,
    })

    const { GET } = await import('@/app/api/frames/route')
    const res = await GET()
    const body = await res.json()
    // History penalises the 100-point rule enough for the 90-point rule to win,
    // unlike a stateless resolution that would pick Morning.
    expect(body[0].output).toMatchObject({
      mode: 'local',
      layoutId: 'layout-2',
      layoutName: 'Evening',
      albumName: 'Evening Album',
    })
    expect(body[0]).toMatchObject({
      layoutId: 'layout-1',
      layoutName: 'Morning',
    })
  })

  it('keeps the display rule layout while its duration window is active', async () => {
    const experienceStore = {
      ...baseStore,
      activeId: 'layout-1',
      layouts: [
        { ...baseStore.layouts[0], id: 'layout-1', name: 'Morning' },
        { ...baseStore.layouts[0], id: 'layout-2', name: 'Evening' },
      ],
      experiences: {
        enabled: true,
        rules: [{
          id: 'rule-evening',
          name: 'Evening rule',
          enabled: true,
          priority: 100,
          when: { days: ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] },
          then: { layoutId: 'layout-2', state: 'action', score: 0, durationMs: 60_000 },
        }],
        settings: { schoolHolidays: [], timezone: 'UTC' },
      },
    }
    await freshDb()
    await seed(experienceStore)
    const { getDb } = await import('@/lib/db')
    const { getTables } = await import('@/lib/db/tables')
    await getDb().insert(getTables().displayHistory).values({
      frameId: 'home',
      decisionId: 'current-decision',
      ruleId: 'rule-evening',
      layoutId: 'layout-2',
      shownAt: new Date(),
      score: 100,
    })

    const { GET } = await import('@/app/api/frames/route')
    const res = await GET()
    const body = await res.json()
    expect(body[0].output).toMatchObject({
      mode: 'local',
      layoutId: 'layout-2',
      layoutName: 'Evening',
    })
  })

  it('uses the console clock offset for canvas timing', async () => {
    await freshDb()
    await seed()
    env.INSTANCE_ID = 'inst-local'
    const { recordClockSample } = await import('@/lib/canvas/clock-service')
    recordClockSample({ at: Date.now(), rttMs: 10, offsetMs: 60_000 })
    const { putCanvasState } = await import('@/lib/canvas/state-store')
    const effectiveAt = Date.now() + 30_000
    await putCanvasState('inst-local', {
      v: 1,
      active: {
        canvasId: 'wall-1', name: 'Preview Wall', revision: 2, effectiveAt, releaseAt: null, slotId: 's1',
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
    expect(body[0].output).toMatchObject({ mode: 'canvas', canvasName: 'Preview Wall', preRoll: false })
  })
})
