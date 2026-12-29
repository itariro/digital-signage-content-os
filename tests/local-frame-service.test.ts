import { afterEach, beforeAll, describe, expect, it } from 'vitest'

const env = process.env as Record<string, string | undefined>

beforeAll(() => {
  delete env.FRAME_MODE
  delete env.DATABASE_URL
  delete env.CONSOLE_ADMIN_TOKEN
  env.FRAME_DB_PATH = ':memory:'
  env.FRAME_DATA_DIR = '/tmp/scratchpad/local-frame-service'
  env.KIOSK_INSTALLER_VERSION_FILE = '/tmp/scratchpad/local-frame-service/missing-installer.version'
})

afterEach(async () => {
  delete env.INSTANCE_ID
  delete env.SYNC_ENDPOINT
  delete env.SYNC_TOKEN
  delete env.SYNC_ENABLED
  delete env.KIOSK_INSTALLER_VERSION_FILE
  const { resetDisplayReport } = await import('@/lib/canvas/reporter')
  resetDisplayReport()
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

async function insertCommand(input: {
  id: string
  instanceId: string
  action: string
  createdAt: Date
  result: Record<string, unknown> | null
  status?: string
}) {
  const { getDb } = await import('@/lib/db')
  const { getTables } = await import('@/lib/db/tables')
  await getDb().insert(getTables().instanceCommands).values({
    id: input.id,
    instanceId: input.instanceId,
    action: input.action,
    payload: null,
    status: input.status ?? 'completed',
    createdBy: 'frame',
    createdAt: input.createdAt,
    dispatchedAt: input.createdAt,
    deliveredAt: input.createdAt,
    completedAt: input.createdAt,
    result: input.result as never,
    error: null,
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

  it('merges the local display report into dashboard canvas telemetry', async () => {
    await freshDb()
    await seed()
    env.INSTANCE_ID = 'local-1'
    const { putCanvasState } = await import('@/lib/canvas/state-store')
    await putCanvasState('local-1', {
      v: 1,
      active: {
        canvasId: 'wall',
        name: 'Wall',
        revision: 1,
        effectiveAt: 0,
        releaseAt: null,
        slotId: 'a',
        config: {
          arrangement: 'row',
          gap: 0,
          align: 'center',
          slots: [{ id: 'a', frameId: null, offset: { x: 0, y: 0 }, scale: 1 }],
          background: '#000000',
          markers: 'identify',
          notifications: 'suppress',
          nightMode: 'inherit',
          maxFps: 30,
        },
        album: null,
      },
      pending: null,
      identify: null,
    })
    const { recordDisplayReport } = await import('@/lib/canvas/reporter')
    recordDisplayReport('local-1', {
      appliedRevision: 7,
      viewportW: 1920,
      viewportH: 1080,
      fpsAvg: 59.4,
    })
    const { buildLocalDashboard } = await import('@/lib/local-frame/service')
    const dashboard = await buildLocalDashboard()
    expect(dashboard.canvas?.revision).toBeGreaterThan(0)
    expect(dashboard.canvas).toMatchObject({
      reportedRevision: 7,
      viewportW: 1920,
      viewportH: 1080,
      fpsAvg: 59.4,
    })
  })

  it('recomputes update availability against the installed versions', async () => {
    await freshDb()
    await seed()
    env.INSTANCE_ID = 'local-1'
    const { APP_VERSION } = await import('@/lib/version')
    const now = Date.now()
    await insertCommand({
      id: 'check-1',
      instanceId: 'local-1',
      action: 'app_update_check',
      createdAt: new Date(now),
      result: {
        ok: true,
        summary: 'Update available',
        data: { latestVersion: APP_VERSION, updateAvailable: true },
      },
    })
    const { buildLocalDashboard, buildLocalFleetSummary } = await import('@/lib/local-frame/service')

    // The stored check said an update was available, but this app is already
    // on that version.
    const dashboard = await buildLocalDashboard()
    expect(dashboard.telemetry).toMatchObject({
      updateAvailable: false,
      latestVersion: APP_VERSION,
    })
    const fleet = await buildLocalFleetSummary()
    expect(fleet).toMatchObject({ updateAvailable: false, latestVersion: APP_VERSION })

    // A newer release makes the update available even when the stored flag was false.
    await insertCommand({
      id: 'check-2',
      instanceId: 'local-1',
      action: 'app_update_check',
      createdAt: new Date(now + 1_000),
      result: {
        ok: true,
        summary: 'Up to date',
        data: { latestVersion: '99.0.0', updateAvailable: false },
      },
    })
    const newerDashboard = await buildLocalDashboard()
    expect(newerDashboard.telemetry).toMatchObject({
      updateAvailable: true,
      latestVersion: '99.0.0',
    })
    const newerFleet = await buildLocalFleetSummary()
    expect(newerFleet).toMatchObject({ updateAvailable: true, latestVersion: '99.0.0' })
  })

  it('finds the latest update check beyond the 25-row command history', async () => {
    await freshDb()
    await seed()
    env.INSTANCE_ID = 'local-1'
    const now = Date.now()
    await insertCommand({
      id: 'check-old',
      instanceId: 'local-1',
      action: 'app_update_check',
      createdAt: new Date(now - 120_000),
      result: {
        ok: true,
        summary: 'Update available',
        data: { latestVersion: '9.9.9', updateAvailable: true },
      },
    })
    for (let index = 0; index < 30; index += 1) {
      await insertCommand({
        id: `log-${index}`,
        instanceId: 'local-1',
        action: 'fetch_logs',
        createdAt: new Date(now + index),
        result: { ok: true, summary: 'Fetched logs' },
      })
    }
    const { buildLocalDashboard, buildLocalFleetSummary } = await import('@/lib/local-frame/service')
    const dashboard = await buildLocalDashboard()
    expect(dashboard.recentCommands).toHaveLength(25)
    expect(dashboard.recentCommands.some((command) => command.action === 'app_update_check')).toBe(false)
    expect(dashboard.telemetry).toMatchObject({
      updateAvailable: true,
      latestVersion: '9.9.9',
    })
    const fleet = await buildLocalFleetSummary()
    expect(fleet).toMatchObject({ updateAvailable: true, latestVersion: '9.9.9' })
  })
})
