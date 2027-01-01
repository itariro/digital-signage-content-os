import crypto from 'node:crypto'
import fs from 'node:fs'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { nanoid } from 'nanoid'

vi.hoisted(() => {
  const env = process.env as Record<string, string | undefined>
  delete env.FRAME_MODE
  delete env.DATABASE_URL
  delete env.INSTANCE_ID
  env.FRAME_DB_PATH = ':memory:'
  env.FRAME_DATA_DIR = '/tmp/scratchpad/virtual-frame-backfill'
})

beforeAll(async () => {
  const { resetSqliteDb } = await import('@/lib/db/sqlite')
  resetSqliteDb()
  const { runMigrations } = await import('@/lib/db/migrate')
  await runMigrations()
})

describe('virtual frame backfill migration', () => {
  it('marks legacy document-only frames virtual without reviving revoked devices', async () => {
    const { getDb } = await import('@/lib/db')
    const { getTables } = await import('@/lib/db/tables')
    const { getSqliteRaw } = await import('@/lib/db/sqlite')
    const { getFrameKind } = await import('@/lib/frame-identity')
    const db = getDb()
    const tables = getTables()
    const now = new Date()
    const data = { activeId: null, layouts: [], presets: [], customFonts: [], schedule: { enabled: false, rules: [], night: { enabled: false } }, albums: [], experiences: { enabled: false, rules: [], settings: { schoolHolidays: [] } } }
    for (const identifier of ['legacy-virtual', 'revoked-device', 'enrolled-device']) {
      await db.insert(tables.frameDocuments).values({
        id: nanoid(10),
        identifier,
        name: identifier,
        data,
        createdAt: now,
        updatedAt: now,
      })
    }
    await db.insert(tables.instances).values({ id: 'enrolled-device', createdAt: now, lastSeenAt: now })
    await db.insert(tables.auditLog).values({
      id: nanoid(10),
      actor: 'operator',
      action: 'revoke_instance',
      targetType: 'instance',
      targetId: 'revoked-device',
      details: null,
      createdAt: now,
    })

    const ddl = fs.readFileSync('drizzle/sqlite/0000_init.sql', 'utf8')
    const statements = ddl
      .split(/;\s*(?:\r?\n|$)/)
      .map((chunk) => chunk.split(/\r?\n/).filter((line) => !line.trim().startsWith('--')).join('\n').trim())
      .filter(Boolean)
    const backfill = statements.find((statement) => statement.includes('frame-kind:'))
    expect(backfill).toBeTruthy()
    const hash = crypto.createHash('sha1').update(backfill!).digest('hex')
    getSqliteRaw().prepare('DELETE FROM _migrations WHERE name = ?').run(hash)
    const { runMigrations } = await import('@/lib/db/migrate')
    await runMigrations()

    expect(await getFrameKind('legacy-virtual')).toBe('virtual')
    expect(await getFrameKind('revoked-device')).toBeNull()
    expect(await getFrameKind('enrolled-device')).toBeNull()
  })
})
