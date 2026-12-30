import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const env = process.env as Record<string, string | undefined>
const ORIGINAL_FETCH = globalThis.fetch

vi.mock('@/lib/canvas/state-store', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/canvas/state-store')>()
  return {
    ...actual,
    applyRemoteCanvasState: vi.fn().mockRejectedValue(new Error('canvas write failed')),
  }
})

beforeAll(() => {
  delete env.FRAME_MODE
  delete env.DATABASE_URL
  delete env.INSTANCE_ID
  env.FRAME_DB_PATH = ':memory:'
  env.FRAME_DATA_DIR = '/tmp/scratchpad/sync-canvas-write'
})

async function freshDb() {
  const { resetSqliteDb } = await import('@/lib/db/sqlite')
  resetSqliteDb()
  const { runMigrations } = await import('@/lib/db/migrate')
  await runMigrations()
}

afterEach(() => {
  globalThis.fetch = ORIGINAL_FETCH
})

describe('pullRemote canvas write failures', () => {
  beforeEach(freshDb)

  it('propagates canvas write failures to the sync cycle', async () => {
    globalThis.fetch = (async () => new Response(JSON.stringify({
      changes: [],
      cursor: 'c',
      resolvedConflicts: [],
      canvas: { revision: 2, state: { v: 1, active: null, pending: null, identify: null } },
    }), { status: 200 })) as typeof fetch

    const { pullRemote } = await import('@/lib/sync/client')
    await expect(pullRemote({ endpoint: 'http://console.test', token: 't', instanceId: 'inst-write' }))
      .rejects.toThrow('canvas write failed')
  })
})
