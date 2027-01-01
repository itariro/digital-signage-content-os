import { eq } from 'drizzle-orm'
import { getDb, type Database } from '@/lib/db'
import { getTables } from '@/lib/db/tables'

export type FrameKind = 'virtual' | 'revoked'

export type FrameKindExecutor = Pick<Database, 'insert' | 'select' | 'delete' | 'update'>

const SCOPE = 'frame-kind'

function key(frameId: string): string {
  return `${SCOPE}:${frameId}`
}

function executeWrite(query: unknown): void | Promise<void> {
  const runnable = query as { run?: () => unknown } & PromiseLike<unknown>
  if (typeof runnable.run === 'function') {
    runnable.run()
    return
  }
  return Promise.resolve(runnable).then(() => undefined)
}

function executeSelect<T>(query: unknown): T[] | Promise<T[]> {
  const selectable = query as { all?: () => T[] } & PromiseLike<T[]>
  if (typeof selectable.all === 'function') return selectable.all()
  return Promise.resolve(selectable)
}

function parseKind(row: { scope?: string; cursor?: string } | undefined): FrameKind | null {
  if (!row || row.scope !== SCOPE) return null
  return row.cursor === 'virtual' || row.cursor === 'revoked' ? row.cursor : null
}

/** Mark a document created without an enrolled device as an explicit virtual frame. */
export function setFrameKind(frameId: string, kind: FrameKind): Promise<void>
export function setFrameKind(
  frameId: string,
  kind: FrameKind,
  db: FrameKindExecutor,
): void | Promise<void>
export function setFrameKind(
  frameId: string,
  kind: FrameKind,
  db?: FrameKindExecutor,
): void | Promise<void> {
  const table = getTables().syncCheckpoints
  const now = new Date()
  const query = (db ?? getDb())
    .insert(table)
    .values({ id: key(frameId), scope: SCOPE, cursor: kind, updatedAt: now })
    .onConflictDoUpdate({ target: table.id, set: { cursor: kind, updatedAt: now } })
  const result = executeWrite(query)
  if (!db) return Promise.resolve(result)
  return result
}

export function getFrameKind(frameId: string): Promise<FrameKind | null>
export function getFrameKind(
  frameId: string,
  db: FrameKindExecutor,
): FrameKind | null | Promise<FrameKind | null>
export function getFrameKind(
  frameId: string,
  db?: FrameKindExecutor,
): FrameKind | null | Promise<FrameKind | null> {
  const table = getTables().syncCheckpoints
  const rows = executeSelect<{ scope: string; cursor: string }>(
    (db ?? getDb())
      .select({ scope: table.scope, cursor: table.cursor })
      .from(table)
      .where(eq(table.id, key(frameId)))
      .limit(1),
  )
  const resolve = (result: { scope: string; cursor: string }[] | undefined) =>
    parseKind(result?.[0])
  if (Array.isArray(rows)) {
    const value = resolve(rows)
    return db ? value : Promise.resolve(value)
  }
  return rows.then(resolve)
}

export function clearFrameKind(frameId: string): Promise<void>
export function clearFrameKind(
  frameId: string,
  db: FrameKindExecutor,
): void | Promise<void>
export function clearFrameKind(
  frameId: string,
  db?: FrameKindExecutor,
): void | Promise<void> {
  const table = getTables().syncCheckpoints
  const result = executeWrite(
    (db ?? getDb()).delete(table).where(eq(table.id, key(frameId))),
  )
  if (!db) return Promise.resolve(result)
  return result
}

export async function listFrameKinds(): Promise<Map<string, FrameKind>> {
  const table = getTables().syncCheckpoints
  const rows = await getDb()
    .select({ id: table.id, scope: table.scope, cursor: table.cursor })
    .from(table)
    .where(eq(table.scope, SCOPE))
  const kinds = new Map<string, FrameKind>()
  const prefix = `${SCOPE}:`
  for (const row of rows) {
    if (row.scope !== SCOPE || !row.id.startsWith(prefix)) continue
    if (row.cursor === 'virtual' || row.cursor === 'revoked') {
      kinds.set(row.id.slice(prefix.length), row.cursor)
    }
  }
  return kinds
}
