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
