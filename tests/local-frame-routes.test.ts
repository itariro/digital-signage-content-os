import { afterEach, beforeAll, describe, expect, it } from 'vitest'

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
  delete env.FRAME_ADMIN_HASH
  delete env.FRAME_ADMIN_SECRET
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

  it('redacts Fetch Logs output for anonymous reads and keeps it for a verified admin', async () => {
    await freshDb()
    env.INSTANCE_ID = 'local-1'
    const { getDb } = await import('@/lib/db')
    const { getTables } = await import('@/lib/db/tables')
    const t = getTables()
    const now = new Date()
    await getDb().insert(t.instanceCommands).values({
      id: 'cmd-logs',
      instanceId: 'local-1',
      action: 'fetch_logs',
      payload: null,
      status: 'completed',
      createdBy: 'frame',
      createdAt: now,
      dispatchedAt: now,
      deliveredAt: now,
      completedAt: now,
      result: { ok: true, summary: 'Fetched logs', stdout: 'private-log-line', stderr: 'private-error' },
      error: null,
    })
    const { NextRequest } = await import('next/server')
    const { GET: status } = await import('@/app/api/admin/frame/status/route')
    const { GET: actions } = await import('@/app/api/admin/frame/actions/route')

    const anonymousDashboard = await (await status(new NextRequest('http://frame:8808/api/admin/frame/status'))).json()
    const anonymousActions = await (await actions(new NextRequest('http://frame:8808/api/admin/frame/actions'))).json()
    for (const command of [anonymousDashboard.recentCommands[0], anonymousActions.commands[0]]) {
      expect(command.result).toMatchObject({ ok: true, summary: 'Fetched logs' })
      expect(command.result.stdout).toBeUndefined()
      expect(command.result.stderr).toBeUndefined()
    }

    const { hashAdminPassword, signAdminSession } = await import('@/lib/frame-admin')
    env.FRAME_ADMIN_HASH = hashAdminPassword('secret-pass')
    env.FRAME_ADMIN_SECRET = 'a'.repeat(32)
    const token = await signAdminSession(env.FRAME_ADMIN_SECRET)
    const Cookie = `dscos_admin=${token}`
    const adminDashboard = await (await status(new NextRequest('http://frame:8808/api/admin/frame/status', { headers: { Cookie } }))).json()
    const adminActions = await (await actions(new NextRequest('http://frame:8808/api/admin/frame/actions', { headers: { Cookie } }))).json()
    expect(adminDashboard.recentCommands[0].result).toMatchObject({
      stdout: 'private-log-line',
      stderr: 'private-error',
    })
    expect(adminActions.commands[0].result).toMatchObject({
      stdout: 'private-log-line',
      stderr: 'private-error',
    })
  })
})
