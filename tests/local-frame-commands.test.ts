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
  delete env.FRAME_ADMIN_HASH
  delete env.FRAME_ADMIN_SECRET
  delete env.ALLOW_INSECURE_LOCAL_WRITES
  delete env.KIOSK_MGMT_PORT
  const { resetSqliteDb } = await import('@/lib/db/sqlite')
  resetSqliteDb()
  const { runMigrations } = await import('@/lib/db/migrate')
  await runMigrations()
})

afterEach(() => {
  delete env.INSTANCE_ID
  delete env.FRAME_ADMIN_HASH
  delete env.FRAME_ADMIN_SECRET
  delete env.ALLOW_INSECURE_LOCAL_WRITES
  delete env.KIOSK_MGMT_PORT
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
    env.ALLOW_INSECURE_LOCAL_WRITES = '1'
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

  it('returns 404 for action routes when INSTANCE_ID is unset', async () => {
    delete env.INSTANCE_ID
    const { POST } = await import('@/app/api/admin/frame/actions/route')
    const { POST: cancel } = await import('@/app/api/admin/frame/actions/[commandId]/cancel/route')
    const req = () => new NextRequest('http://frame:8808/api/admin/frame/actions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'sync_now' }),
    })
    expect((await POST(req())).status).toBe(404)
    expect((await cancel(req(), { params: Promise.resolve({ commandId: 'missing' }) })).status).toBe(404)
  })

  it('requires a configured admin session for action and cancel routes without local bypass', async () => {
    const { hashAdminPassword, signAdminSession } = await import('@/lib/frame-admin')
    const { POST } = await import('@/app/api/admin/frame/actions/route')
    const { POST: cancel } = await import('@/app/api/admin/frame/actions/[commandId]/cancel/route')
    const actionRequest = (cookie?: string) => new NextRequest('http://frame:8808/api/admin/frame/actions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: JSON.stringify({ action: 'sync_now' }),
    })

    // No admin configured and no bypass (test env) is still denied.
    const unconfigured = await POST(actionRequest())
    expect(unconfigured.status).toBe(401)
    expect((await unconfigured.json()).error).toBe('admin_password_not_configured')

    // A hash without a usable secret stays read-only, matching the port gate.
    env.FRAME_ADMIN_HASH = hashAdminPassword('secret-pass')
    env.FRAME_ADMIN_SECRET = 'too-short'
    const misconfigured = await POST(actionRequest())
    expect(misconfigured.status).toBe(401)
    expect((await misconfigured.json()).error).toBe('admin_password_not_configured')

    env.FRAME_ADMIN_SECRET = 'a'.repeat(32)
    const denied = await POST(actionRequest())
    expect(denied.status).toBe(401)
    expect((await denied.json()).error).toBe('unauthorized')

    const cancelDenied = await cancel(actionRequest(), { params: Promise.resolve({ commandId: 'missing' }) })
    expect(cancelDenied.status).toBe(401)

    const token = await signAdminSession(env.FRAME_ADMIN_SECRET)
    const allowed = await POST(actionRequest(`dscos_admin=${token}`))
    expect(allowed.status).toBe(202)

    const cancelAllowed = await cancel(actionRequest(`dscos_admin=${token}`), {
      params: Promise.resolve({ commandId: 'missing' }),
    })
    expect(cancelAllowed.status).toBe(404)
  })
})
