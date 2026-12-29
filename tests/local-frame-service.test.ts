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
