import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'

const env = process.env as Record<string, string | undefined>

beforeAll(() => {
  env.FRAME_MODE = 'instance'
  delete env.DATABASE_URL
  env.FRAME_DB_PATH = ':memory:'
  env.FRAME_DATA_DIR = '/tmp/scratchpad/frame-dashboard-review'
})

const ORIGINAL_FETCH = globalThis.fetch
afterEach(() => { globalThis.fetch = ORIGINAL_FETCH })

async function freshDb() {
  const { resetSqliteDb } = await import('@/lib/db/sqlite')
  resetSqliteDb()
  const { resetStoreCache } = await import('@/lib/store')
  resetStoreCache()
  const { runMigrations } = await import('@/lib/db/migrate')
  await runMigrations()
}

function minimalTelemetry(overrides: Record<string, unknown> = {}) {
  return {
    reportedAt: new Date().toISOString(),
    uptimeSeconds: 100,
    appUptimeSeconds: 50,
    appStatus: 'healthy' as const,
    systemStatus: 'healthy' as const,
    appVersion: '0.10.0',
    ...overrides,
  }
}

describe('frame command delivery', () => {
  it('returns only commands this call actually claimed and acknowledges delivery before execution', async () => {
    await freshDb()
    const {
      acknowledgeCommandDelivery,
      claimPendingCommands,
      createInstanceCommand,
      recordCommandResult,
    } = await import('@/lib/console/commands-service')
    const first = await createInstanceCommand({ instanceId: 'frame-a', action: 'sync_now', createdBy: 'test' })
    await createInstanceCommand({ instanceId: 'frame-a', action: 'app_diagnostics', createdBy: 'test' })

    const now = new Date()
    const claimed = await claimPendingCommands('frame-a', now)
    expect(claimed).toHaveLength(2)
    expect(claimed.every((c) => c.status === 'running' && c.deliveredAt === null)).toBe(true)
    expect(await claimPendingCommands('frame-a', now)).toHaveLength(0)

    const accepted = await acknowledgeCommandDelivery(
      'frame-a',
      claimed.map((c) => ({ id: c.id, dispatchedAt: c.dispatchedAt as string })),
    )
    expect(accepted.sort()).toEqual(claimed.map((c) => c.id).sort())
    expect(await acknowledgeCommandDelivery(
      'frame-a',
      claimed.map((c) => ({ id: c.id, dispatchedAt: new Date(now.getTime() - 1).toISOString() })),
    )).toHaveLength(0)

    expect(await recordCommandResult('frame-a', first.id, 'completed', { ok: true, summary: 'done' })).toBe('updated')
    expect(await recordCommandResult('frame-a', first.id, 'completed', { ok: true, summary: 'again' })).toBe('conflict')
    expect(await recordCommandResult('other-frame', first.id, 'completed')).toBe('not_found')
  })

  it('cancels only unacknowledged commands and recovers stale claims without re-running delivered work', async () => {
    await freshDb()
    const {
      acknowledgeCommandDelivery,
      cancelInstanceCommand,
      claimPendingCommands,
      createInstanceCommand,
      recoverStaleCommands,
      COMMAND_CLAIM_LEASE_MS,
      COMMAND_RESULT_TIMEOUT_MS,
    } = await import('@/lib/console/commands-service')

    const cancellable = await createInstanceCommand({ instanceId: 'frame-b', action: 'sync_now', createdBy: 'test' })
    const staleClaim = await createInstanceCommand({ instanceId: 'frame-b', action: 'sync_now', createdBy: 'test' })
    const staleAck = await createInstanceCommand({ instanceId: 'frame-b', action: 'sync_now', createdBy: 'test' })

    const now = new Date('2026-11-30T10:00:00.000Z')
    const claimed = await claimPendingCommands('frame-b', now)
    expect(claimed.map((c) => c.id)).toEqual([cancellable.id, staleClaim.id, staleAck.id])
    expect(await cancelInstanceCommand('frame-b', cancellable.id)).toBe('cancelled')
    expect(await acknowledgeCommandDelivery('frame-b', [{ id: staleAck.id, dispatchedAt: now.toISOString() }], now)).toEqual([staleAck.id])

    const later = new Date(now.getTime() + COMMAND_CLAIM_LEASE_MS + 1)
    expect((await claimPendingCommands('frame-b', later)).map((c) => c.id)).toEqual([staleClaim.id])

    const muchLater = new Date(now.getTime() + COMMAND_RESULT_TIMEOUT_MS + 1)
    expect(await recoverStaleCommands('frame-b', muchLater)).toBe(1)
    expect(await recoverStaleCommands('frame-b', muchLater)).toBe(0)

    const { getDb } = await import('@/lib/db')
    const { getTables } = await import('@/lib/db/tables')
    const rows = await getDb().select().from(getTables().instanceCommands)
    const recovered = rows.find((r) => r.id === staleAck.id)
    expect(recovered?.status).toBe('failed')
    expect(recovered?.error).toContain('may have executed')
  })
})

describe('connection state', () => {
  it('uses the frame report interval instead of a fixed ten-minute cutoff', async () => {
    const { classifyConnectionState, reportIntervalMinutes } = await import('@/lib/console/telemetry-types')
    const now = Date.parse('2026-11-30T12:00:00.000Z')
    expect(reportIntervalMinutes({ syncIntervalMinutes: 15 })).toBe(15)
    expect(classifyConnectionState(new Date(now - 12 * 60_000), now, 15)).toBe('online')
    expect(classifyConnectionState(new Date(now - 20 * 60_000), now, 15)).toBe('stale')
    expect(classifyConnectionState(new Date(now - 40 * 60_000), now, 15)).toBe('offline')
    expect(classifyConnectionState(new Date(now - 12 * 60_000), now, 1)).toBe('offline')
  })
})

describe('telemetry persistence', () => {
  it('preserves a checked release until a new report or a version change', async () => {
    await freshDb()
    const { getDb } = await import('@/lib/db')
    const { getTables } = await import('@/lib/db/tables')
    const db = getDb()
    const tables = getTables()
    await db.insert(tables.instances).values({ id: 'frame-c', createdAt: new Date() })
    const { upsertInstanceTelemetry } = await import('@/lib/console/telemetry-service')

    await upsertInstanceTelemetry('frame-c', minimalTelemetry({
      latestVersion: '0.11.0',
      updateAvailable: true,
    }) as never)
    await upsertInstanceTelemetry('frame-c', minimalTelemetry({
      latestVersion: null,
      updateAvailable: false,
    }) as never)

    let [row] = await db.select().from(tables.instanceTelemetry).where(eq(tables.instanceTelemetry.instanceId, 'frame-c'))
    expect(row.updateAvailable).toBe(true)
    expect(row.latestVersion).toBe('0.11.0')

    await upsertInstanceTelemetry('frame-c', minimalTelemetry({
      appVersion: '0.11.0',
      latestVersion: null,
      updateAvailable: false,
    }) as never)
    ;[row] = await db.select().from(tables.instanceTelemetry).where(eq(tables.instanceTelemetry.instanceId, 'frame-c'))
    expect(row.updateAvailable).toBe(false)
    expect(row.latestVersion).toBeNull()
  })
})

describe('remote command guards', () => {
  it('reports privileged helper failures instead of assuming success', async () => {
    const { executeRemoteCommand, REMOTE_ACTION_HELPER } = await import('@/lib/kiosk/remote-commands')
    const calls: Array<{ cmd: string; args: string[] }> = []
    const deny = {
      platform: 'linux' as const,
      execFile: (cmd: string, args: string[]) => {
        calls.push({ cmd, args })
        return { status: 1, stdout: '', stderr: 'permission denied' }
      },
    }

    const denied = await executeRemoteCommand({ id: '1', action: 'app_update_apply' }, deny)
    expect(denied.ok).toBe(false)
    expect(calls[0]).toEqual({ cmd: 'sudo', args: ['-n', REMOTE_ACTION_HELPER, 'update-apply'] })

    const accepted = await executeRemoteCommand(
      { id: '2', action: 'app_restart' },
      {
        platform: 'linux',
        execFile: () => ({ status: 0, stdout: 'scheduled', stderr: '' }),
      },
    )
    expect(accepted.ok).toBe(true)
    expect(accepted.summary).toContain('privileged helper')
  })

  it('reports an in-progress sync as a failure and rejects unknown actions', async () => {
    const { executeRemoteCommand } = await import('@/lib/kiosk/remote-commands')
    const skipped = await executeRemoteCommand(
      { id: '1', action: 'sync_now' },
      { runSync: async () => ({ status: 'skipped' }) },
    )
    expect(skipped.ok).toBe(false)
    expect(skipped.data?.skipped).toBe(true)

    const unknown = await executeRemoteCommand(
      { id: '2', action: 'not_an_action' as never },
      { platform: 'linux' },
    )
    expect(unknown.ok).toBe(false)
    expect(unknown.summary).toContain('Unsupported remote command')

    let executed = false
    const reload = await executeRemoteCommand(
      { id: '3', action: 'display_reload' },
      {
        platform: 'darwin',
        execFile: () => {
          executed = true
          return { status: 0, stdout: '', stderr: '' }
        },
      },
    )
    expect(reload.ok).toBe(false)
    expect(reload.summary).toContain('only supported on Linux')
    expect(executed).toBe(false)
  })

  it('fetches logs through the privileged helper with clamped line counts', async () => {
    const { executeRemoteCommand, REMOTE_ACTION_HELPER } = await import('@/lib/kiosk/remote-commands')
    const calls: Array<{ cmd: string; args: string[] }> = []
    const execFile = (cmd: string, args: string[]) => {
      calls.push({ cmd, args })
      return { status: 0, stdout: 'log line', stderr: '' }
    }

    const high = await executeRemoteCommand({ id: '1', action: 'fetch_logs', payload: { lines: 500 } }, { platform: 'linux', execFile })
    expect(high.ok).toBe(true)
    expect(calls[0]).toEqual({ cmd: 'sudo', args: ['-n', REMOTE_ACTION_HELPER, 'logs', '300'] })

    const low = await executeRemoteCommand({ id: '2', action: 'fetch_logs', payload: { lines: 1 } }, { platform: 'linux', execFile })
    expect(low.ok).toBe(true)
    expect(calls[1]).toEqual({ cmd: 'sudo', args: ['-n', REMOTE_ACTION_HELPER, 'logs', '10'] })

    const fallbackCalls: Array<{ cmd: string; args: string[] }> = []
    const fallback = await executeRemoteCommand(
      { id: '3', action: 'fetch_logs', payload: { lines: 20 } },
      {
        platform: 'linux',
        execFile: (cmd: string, args: string[]) => {
          fallbackCalls.push({ cmd, args })
          if (cmd === 'sudo') return { status: 2, stdout: '', stderr: 'usage: dscos-remote-action' }
          return { status: 0, stdout: 'direct log', stderr: '' }
        },
      },
    )
    expect(fallback.ok).toBe(true)
    expect(fallback.stdout).toBe('direct log')
    expect(fallbackCalls).toEqual([
      { cmd: 'sudo', args: ['-n', REMOTE_ACTION_HELPER, 'logs', '20'] },
      { cmd: 'journalctl', args: ['-u', 'dscos', '-n', '20', '--no-pager'] },
    ])
  })

  it('treats postgres mode as skipped for frame queue resets', async () => {
    const originalMode = env.FRAME_MODE
    env.FRAME_MODE = 'console'
    try {
      const { executeRemoteCommand } = await import('@/lib/kiosk/remote-commands')
      const result = await executeRemoteCommand({ id: '1', action: 'clear_sync_errors' })
      expect(result.ok).toBe(false)
      expect(result.data?.status).toBe('skipped')
      expect(result.summary).toContain('postgres')
    } finally {
      env.FRAME_MODE = originalMode
    }
  })

  it('rejects non-semver release versions before any network request', async () => {
    const { fetchLatestRelease } = await import('@/lib/kiosk/updater')
    const noFetch = (async () => { throw new Error('fetch should not be called') }) as typeof fetch
    await expect(fetchLatestRelease(noFetch, '../tags/evil')).rejects.toThrow('invalid release version')
  })
})
