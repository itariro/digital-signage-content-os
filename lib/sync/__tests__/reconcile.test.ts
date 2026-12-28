import { describe, it, expect, beforeEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'

const env = process.env as Record<string, string | undefined>
let dir: string

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sync-reconcile-'))
  env.FRAME_MODE = 'instance'
  delete env.DATABASE_URL
  env.FRAME_DB_PATH = ':memory:'
  env.FRAME_DATA_DIR = path.join(dir, 'data')
})

async function freshDb() {
  const { resetSqliteDb } = await import('@/lib/db/sqlite')
  resetSqliteDb()
  const { runMigrations } = await import('@/lib/db/migrate')
  await runMigrations()
}

describe('reconcileSyncState', () => {
  it('retires queue, conflict, and checkpoint rows not owned by the current instance', async () => {
    await freshDb()
    const { enqueueChange } = await import('@/lib/sync/queue')
    const { recordConflict } = await import('@/lib/sync/conflicts')
    const { getDb } = await import('@/lib/db')
    const { getTables } = await import('@/lib/db/tables')
    const t = getTables()
    await enqueueChange({ entityType: 'frame_document', entityId: 'home', operation: 'upsert', payload: {}, idempotencyKey: 'q-home' })
    await enqueueChange({ entityType: 'frame_document', entityId: 'old-inst', operation: 'upsert', payload: {}, idempotencyKey: 'q-old' })
    await enqueueChange({ entityType: 'frame_document', entityId: 'new-inst', operation: 'upsert', payload: {}, idempotencyKey: 'q-new' })
    await recordConflict({ instanceId: 'old-inst', entityType: 'frame_document', entityId: 'old-inst', localRevision: 1, remoteRevision: 2 })
    await recordConflict({ instanceId: 'new-inst', entityType: 'frame_document', entityId: 'new-inst', localRevision: 1, remoteRevision: 2 })
    await getDb().insert(t.syncCheckpoints).values([
      { id: 'old-inst', scope: 'pull', cursor: 'old', updatedAt: new Date() },
      { id: 'new-inst', scope: 'pull', cursor: 'new', updatedAt: new Date() },
      { id: 'canvas-rev:old-inst', scope: 'canvas-revision', cursor: '7', updatedAt: new Date() },
      { id: 'canvas-rev:new-inst', scope: 'canvas-revision', cursor: '9', updatedAt: new Date() },
      { id: 'canvas-deploy-rev:layout-1', scope: 'canvas-deploy-revision', cursor: '4', updatedAt: new Date() },
    ])

    const { reconcileSyncState } = await import('@/lib/sync/reconcile')
    const result = await reconcileSyncState('new-inst')

    expect(result).toEqual({ removedQueue: 2, removedConflicts: 1, removedCheckpoints: 1 })
    const queue = await getDb().select().from(t.syncQueue)
    expect(queue.map((r) => r.entityId)).toEqual(['new-inst'])
    const conflicts = await getDb().select().from(t.syncConflicts)
    expect(conflicts.map((r) => r.instanceId)).toEqual(['new-inst'])
    const checkpoints = await getDb().select().from(t.syncCheckpoints)
    expect(checkpoints.map((r) => r.id).sort()).toEqual([
      'canvas-deploy-rev:layout-1',
      'canvas-rev:new-inst',
      'canvas-rev:old-inst',
      'new-inst',
    ])
  })
})

describe('reconcileAfterEnroll', () => {
  it('cleans the frame database at the enrolled data dir', async () => {
    const dataDir = path.join(dir, 'enrolled-data')
    fs.mkdirSync(dataDir, { recursive: true })
    const dbPath = path.join(dataDir, 'frame.db')
    const db = new Database(dbPath)
    db.exec(`
      CREATE TABLE sync_queue (id TEXT PRIMARY KEY, entity_id TEXT NOT NULL);
      CREATE TABLE sync_conflicts (id TEXT PRIMARY KEY, instance_id TEXT NOT NULL);
      CREATE TABLE sync_checkpoints (id TEXT PRIMARY KEY, scope TEXT NOT NULL, cursor TEXT NOT NULL);
      INSERT INTO sync_queue (id, entity_id) VALUES ('q1', 'home'), ('q2', 'old-inst'), ('q3', 'new-inst');
      INSERT INTO sync_conflicts (id, instance_id) VALUES ('c1', 'old-inst'), ('c2', 'new-inst');
      INSERT INTO sync_checkpoints (id, scope, cursor) VALUES
        ('old-inst', 'pull', 'a'),
        ('new-inst', 'pull', 'b'),
        ('canvas-rev:old-inst', 'canvas-revision', '5'),
        ('canvas-deploy-rev:layout-1', 'canvas-deploy-revision', '2');
    `)
    db.close()
    const envFile = path.join(dir, 'frame.env')
    fs.writeFileSync(envFile, `INSTANCE_ID=new-inst\nFRAME_DATA_DIR=${dataDir}\n`)

    const { reconcileAfterEnroll } = await import('@/lib/sync/reconcile')
    const result = reconcileAfterEnroll(envFile, {})
    expect(result).toEqual({ removedQueue: 2, removedConflicts: 1, removedCheckpoints: 1 })

    const check = new Database(dbPath, { readonly: true })
    expect((check.prepare('SELECT entity_id FROM sync_queue').all() as Array<{ entity_id: string }>).map((r) => r.entity_id)).toEqual(['new-inst'])
    expect((check.prepare('SELECT instance_id FROM sync_conflicts').all() as Array<{ instance_id: string }>).map((r) => r.instance_id)).toEqual(['new-inst'])
    expect(
      (check.prepare('SELECT id FROM sync_checkpoints').all() as Array<{ id: string }>).map((r) => r.id).sort(),
    ).toEqual(['canvas-deploy-rev:layout-1', 'canvas-rev:old-inst', 'new-inst'])
    check.close()
  })

  it('is a no-op when the database does not exist yet', async () => {
    const envFile = path.join(dir, 'missing.env')
    fs.writeFileSync(envFile, `INSTANCE_ID=new-inst\nFRAME_DATA_DIR=${path.join(dir, 'nope')}\n`)
    const { reconcileAfterEnroll } = await import('@/lib/sync/reconcile')
    expect(reconcileAfterEnroll(envFile, {})).toEqual({ removedQueue: 0, removedConflicts: 0, removedCheckpoints: 0 })
  })
})
