import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest'
import { eq } from 'drizzle-orm'

// Task 9 — checkpoints (M2, spec §8.3): the pull cursor must be persisted
// and sent as `since` on the next cycle instead of re-pulling everything.
const env = process.env as Record<string, string | undefined>

beforeAll(() => {
  env.FRAME_MODE = 'instance'
  delete env.DATABASE_URL
  env.FRAME_DB_PATH = ':memory:'
  env.FRAME_DATA_DIR = '/tmp/scratchpad/checkpoint-adata'
  env.SYNC_ENDPOINT = 'http://fake'
  env.SYNC_TOKEN = 't'
  env.INSTANCE_ID = 'inst-cp'
})

async function freshDb() {
  const { resetSqliteDb } = await import('@/lib/db/sqlite')
  resetSqliteDb()
  const { resetStoreCache } = await import('@/lib/store')
  resetStoreCache()
  const { runMigrations } = await import('@/lib/db/migrate')
  await runMigrations()
}

const ORIGINAL_FETCH = globalThis.fetch
let pullUrls: string[] = []
let resultPosts: Array<{ id: string; body: Record<string, unknown> }> = []

function stubConsole(cursor: string, pendingCommands: Array<{ id: string; action: string; dispatchedAt: string }> = []) {
  pullUrls = []
  resultPosts = []
  globalThis.fetch = (async (input: any, init: any) => {
    const url = String(input)
    if (url.endsWith('/api/sync/push')) {
      return Response.json({ accepted: [], conflicts: [], rejected: [] })
    }
    if (url.includes('/api/sync/pull')) {
      pullUrls.push(url)
      return Response.json({ changes: [], cursor, resolvedConflicts: [] })
    }
    // Telemetry must not be mistaken for a pull request in these tests.
    if (url.endsWith('/api/sync/telemetry')) {
      return Response.json({ ok: true, pendingCommands })
    }
    if (url.endsWith('/api/sync/commands/delivery')) {
      return Response.json({ ok: true, accepted: pendingCommands.map((c) => c.id) })
    }
    const resultMatch = url.match(/\/api\/sync\/commands\/([^/]+)\/result$/)
    if (resultMatch) {
      resultPosts.push({ id: decodeURIComponent(resultMatch[1]), body: JSON.parse(String(init.body)) })
      return Response.json({ ok: true })
    }
    return Response.json({ changes: [], cursor, resolvedConflicts: [] })
  }) as typeof globalThis.fetch
}
afterEach(() => {
  globalThis.fetch = ORIGINAL_FETCH
  vi.restoreAllMocks()
})

async function checkpointRow(instanceId: string) {
  const { getDb } = await import('@/lib/db')
  const { getTables } = await import('@/lib/db/tables')
  const db = getDb()
  const { syncCheckpoints } = getTables()
  const [row] = await db.select().from(syncCheckpoints).where(eq(syncCheckpoints.id, instanceId))
  return row
}

describe('sync checkpoints', () => {
  it('runSyncCycle persists the returned cursor to sync_checkpoints', async () => {
    await freshDb()
    const C1 = new Date(Date.now() - 60_000).toISOString()
    stubConsole(C1)
    const { runSyncCycle } = await import('@/lib/sync/client')
    const outcome = await runSyncCycle({ endpoint: 'http://fake', token: 't', instanceId: 'inst-cp' })

    expect(outcome).toMatchObject({ status: 'completed', cursor: C1 })
    const row = await checkpointRow('inst-cp')
    expect(row?.cursor).toBe(C1)
  })

  it('the next cycle sends the stored cursor as `since`', async () => {
    await freshDb()
    const C1 = new Date(Date.now() - 120_000).toISOString()
    const C2 = new Date(Date.now() - 60_000).toISOString()
    const { runSyncCycle } = await import('@/lib/sync/client')

    stubConsole(C1)
    await runSyncCycle({ endpoint: 'http://fake', token: 't', instanceId: 'inst-cp2' })
    stubConsole(C2)
    await runSyncCycle({ endpoint: 'http://fake', token: 't', instanceId: 'inst-cp2' })

    expect(pullUrls.length).toBe(1)
    expect(pullUrls[0]).toContain(`since=${encodeURIComponent(C1)}`)
    const row = await checkpointRow('inst-cp2')
    expect(row.cursor).toBe(C2)
  })

  it('runs a queued sync_now after the guard is released', async () => {
    await freshDb()
    const { createInstanceCommand } = await import('@/lib/console/commands-service')
    const cmd = await createInstanceCommand({
      instanceId: 'inst-cp',
      action: 'sync_now',
      createdBy: 'test',
    })
    const C1 = new Date(Date.now() - 30_000).toISOString()
    stubConsole(C1, [{ id: cmd.id, action: 'sync_now', dispatchedAt: new Date().toISOString() }])

    const { runSyncCycle } = await import('@/lib/sync/client')
    await runSyncCycle({ endpoint: 'http://fake', token: 't', instanceId: 'inst-cp' })

    await vi.waitFor(() => expect(resultPosts).toHaveLength(1))
    // One pull for the outer cycle and one for sync_now itself.
    expect(pullUrls).toHaveLength(2)
    expect(resultPosts[0]).toMatchObject({ id: cmd.id, body: { status: 'completed' } })
  })
})
