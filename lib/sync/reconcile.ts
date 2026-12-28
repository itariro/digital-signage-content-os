import Database from 'better-sqlite3'
import fs from 'node:fs'
import path from 'node:path'
import { drizzle as sqliteDrizzle } from 'drizzle-orm/better-sqlite3'
import { and, eq, ne } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { getDatabaseMode } from '@/lib/db/mode'
import { getTables } from '@/lib/db/tables'
import { parseFrameEnv } from '@/lib/kiosk/frame-env'

export interface ReconcileResult {
  removedQueue: number
  removedConflicts: number
  removedCheckpoints: number
}

const EMPTY: ReconcileResult = { removedQueue: 0, removedConflicts: 0, removedCheckpoints: 0 }

type SqliteDb = ReturnType<typeof sqliteDrizzle>

/**
 * Retire sync state that belongs to a previous frame identity. Queue rows,
 * conflicts, and pull checkpoints keyed by another instance can never be
 * accepted by the current console, so they would sit in conflict forever.
 * Canvas revision floors live in the same table under other keys and must
 * stay: they keep revisions climbing after canvas state rows are deleted.
 */
export async function reconcileSyncState(instanceId: string): Promise<ReconcileResult> {
  if (getDatabaseMode() !== 'sqlite') return { ...EMPTY }
  // Narrow to the sqlite driver: the early return above guarantees it.
  const db = getDb() as unknown as SqliteDb
  const t = getTables()
  const queue = db.delete(t.syncQueue).where(ne(t.syncQueue.entityId, instanceId)).run()
  const conflicts = db.delete(t.syncConflicts).where(ne(t.syncConflicts.instanceId, instanceId)).run()
  const checkpoints = db
    .delete(t.syncCheckpoints)
    .where(and(eq(t.syncCheckpoints.scope, 'pull'), ne(t.syncCheckpoints.id, instanceId)))
    .run()
  return {
    removedQueue: Number(queue.changes ?? 0),
    removedConflicts: Number(conflicts.changes ?? 0),
    removedCheckpoints: Number(checkpoints.changes ?? 0),
  }
}

function tableExists(db: Database.Database, table: string): boolean {
  const row = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)
  return Boolean(row)
}

/**
 * Open the frame database directly after enrollment (the app is still running
 * its old process and may not have the new env loaded yet) and retire rows
 * owned by the previous instance.
 */
export function reconcileAfterEnroll(
  envFile: string,
  env: Record<string, string | undefined> = process.env,
): ReconcileResult {
  // fs.existsSync(envFile) resolves at runtime; the env file is outside the
  // app tree, so it must not be traced into the server bundle.
  if (!fs.existsSync(/*turbopackIgnore: true*/ envFile)) return { ...EMPTY }
  const vars = parseFrameEnv(fs.readFileSync(envFile, 'utf8'))
  const instanceId = vars.INSTANCE_ID
  if (!instanceId) return { ...EMPTY }
  const dbPath = env.FRAME_DB_PATH
    || vars.FRAME_DB_PATH
    || path.join(env.FRAME_DATA_DIR || vars.FRAME_DATA_DIR || '/var/lib/dscos/data', 'frame.db')
  // fs.existsSync(dbPath) resolves at runtime; the DB lives in data dir,
  // outside the app tree, so it must not be traced into the server bundle.
  if (!fs.existsSync(/*turbopackIgnore: true*/ dbPath)) return { ...EMPTY }

  const db = new Database(dbPath)
  try {
    db.pragma('busy_timeout = 5000')
    const result = { ...EMPTY }
    if (tableExists(db, 'sync_queue')) {
      result.removedQueue = Number(db.prepare('DELETE FROM sync_queue WHERE entity_id != ?').run(instanceId).changes ?? 0)
    }
    if (tableExists(db, 'sync_conflicts')) {
      result.removedConflicts = Number(db.prepare('DELETE FROM sync_conflicts WHERE instance_id != ?').run(instanceId).changes ?? 0)
    }
    if (tableExists(db, 'sync_checkpoints')) {
      result.removedCheckpoints = Number(
        db.prepare("DELETE FROM sync_checkpoints WHERE scope = 'pull' AND id != ?").run(instanceId).changes ?? 0,
      )
    }
    return result
  } finally {
    db.close()
  }
}
