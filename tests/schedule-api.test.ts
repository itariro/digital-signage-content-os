import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { NextRequest } from 'next/server'
import { nanoid } from 'nanoid'

const env = process.env as Record<string, string | undefined>
const originalNodeEnv = env.NODE_ENV

beforeAll(() => {
  delete env.FRAME_MODE
  delete env.DATABASE_URL
  delete env.INSTANCE_ID
  env.FRAME_DB_PATH = ':memory:'
  env.FRAME_DATA_DIR = '/tmp/scratchpad/schedule-api'
})

afterAll(() => {
  if (originalNodeEnv === undefined) delete env.NODE_ENV
  else env.NODE_ENV = originalNodeEnv
})

beforeEach(async () => {
  env.CONSOLE_ADMIN_TOKEN = 'schedule-admin'
  const { resetSqliteDb } = await import('@/lib/db/sqlite')
  resetSqliteDb()
  const { resetStoreCache } = await import('@/lib/store')
  resetStoreCache()
  const { runMigrations } = await import('@/lib/db/migrate')
  await runMigrations()
})

afterEach(() => {
  delete env.CONSOLE_ADMIN_TOKEN
})

const baseStore = {
  activeId: 'l1',
  layouts: [
    {
      id: 'l1',
      name: 'Default',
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
        albumId: null,
      },
    },
  ],
  albums: [],
  presets: [],
  customFonts: [],
  schedule: {
    enabled: true,
    timezone: 'Australia/Melbourne',
    rules: [],
    night: { enabled: false, start: '22:00', end: '06:00', brightness: 50, warmth: 0, hideSeconds: false },
  },
  experiences: { enabled: false, rules: [], settings: { schoolHolidays: [] } },
}

function schedule(overrides: Record<string, unknown> = {}) {
  return {
    enabled: true,
    timezone: 'Australia/Melbourne',
    rules: [
      {
        id: 'r1',
        layoutId: 'l1',
        days: [1, 2, 3, 4, 5],
        start: '09:00',
        end: '10:00',
        startDate: '2027-01-04',
        endDate: '2027-01-08',
      },
    ],
    night: { enabled: false, start: '22:00', end: '06:00', brightness: 50, warmth: 0, hideSeconds: false },
    ...overrides,
  }
}

async function seedFrame(identifier = 'frame-a') {
  const { getDb } = await import('@/lib/db')
  const { getTables } = await import('@/lib/db/tables')
  const db = getDb()
  const tables = getTables()
  const now = new Date()
  await db.insert(tables.frameDocuments).values({
    id: nanoid(10),
    identifier,
    name: `Frame ${identifier}`,
    data: structuredClone(baseStore),
    createdAt: now,
    updatedAt: now,
    revision: 4,
  })
  return { db, tables }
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

function putSchedule(frameId: string, body: unknown) {
  return new NextRequest(`http://localhost/api/schedule?frame=${frameId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('PUT /api/schedule with date-specific rules', () => {
  it('rejects an end date before the start date', async () => {
    await seedFrame()
    const { PUT } = await import('@/app/api/schedule/route')
    const invalid = schedule({
      rules: [
        {
          id: 'r1',
          layoutId: 'l1',
          days: [1],
          start: '09:00',
          end: '10:00',
          startDate: '2027-01-08',
          endDate: '2027-01-04',
        },
      ],
    })
    const response = await PUT(putSchedule('frame-a', invalid))
    expect(response.status).toBe(400)
    expect((await response.json()).error).toMatch(/End date/)
  })

  it('saves date-specific rules and bumps the frame document revision', async () => {
    const { db, tables } = await seedFrame()
    const { PUT } = await import('@/app/api/schedule/route')
    const response = await PUT(putSchedule('frame-a', schedule()))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.store.schedule.rules[0]).toMatchObject({
      startDate: '2027-01-04',
      endDate: '2027-01-08',
    })
    expect(body.store.schedule.timezone).toBe('Australia/Melbourne')
    const [row] = await db
      .select()
      .from(tables.frameDocuments)
      .where(eq(tables.frameDocuments.identifier, 'frame-a'))
    expect(row.revision).toBe(5)
    const stored = row.data as { schedule: { rules: Array<{ startDate?: string }> } }
    expect(stored.schedule.rules[0].startDate).toBe('2027-01-04')
  })

  it('blocks date-specific schedules without the capability and allows capable kiosks', async () => {
    const { db, tables } = await seedFrame('frame-old')
    await db.insert(tables.instances).values({ id: 'frame-old', createdAt: new Date(), lastSeenAt: new Date() })
    await seedTelemetry('frame-old', '0.12.0')
    const { PUT } = await import('@/app/api/schedule/route')
    const blocked = await PUT(putSchedule('frame-old', schedule()))
    expect(blocked.status).toBe(409)
    expect((await blocked.json()).error).toContain('schedule-dates')
    const [before] = await db
      .select()
      .from(tables.frameDocuments)
      .where(eq(tables.frameDocuments.identifier, 'frame-old'))
    expect(before.revision).toBe(4)
    expect((before.data as typeof baseStore).schedule.rules).toEqual([])

    await db
      .update(tables.instanceTelemetry)
      .set({ appVersion: '0.13.1', details: { capabilities: ['schedule-dates'] } })
      .where(eq(tables.instanceTelemetry.instanceId, 'frame-old'))
    const allowed = await PUT(putSchedule('frame-old', schedule()))
    expect(allowed.status).toBe(200)
    const [after] = await db
      .select()
      .from(tables.frameDocuments)
      .where(eq(tables.frameDocuments.identifier, 'frame-old'))
    expect(after.revision).toBe(5)
  })

  it('applies the same date-rule capability gate to config push', async () => {
    const { db, tables } = await seedFrame('frame-push')
    await db.insert(tables.instances).values({ id: 'frame-push', createdAt: new Date(), lastSeenAt: new Date() })
    await seedTelemetry('frame-push', '0.12.0')
    const { POST } = await import('@/app/api/instances/[id]/config/route')
    const request = () =>
      new NextRequest('http://localhost/api/instances/frame-push/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-token': 'schedule-admin' },
        body: JSON.stringify({ schedule: schedule() }),
      })
    const blocked = await POST(request(), { params: Promise.resolve({ id: 'frame-push' }) })
    expect(blocked.status).toBe(409)

    const { getDb } = await import('@/lib/db')
    const { getTables } = await import('@/lib/db/tables')
    await getDb()
      .update(getTables().instanceTelemetry)
      .set({ appVersion: '0.13.1', details: { capabilities: ['schedule-dates'] } })
      .where(eq(getTables().instanceTelemetry.instanceId, 'frame-push'))
    const allowed = await POST(request(), { params: Promise.resolve({ id: 'frame-push' }) })
    expect(allowed.status).toBe(200)
  })
})
