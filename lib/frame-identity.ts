import { eq } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { getTables } from '@/lib/db/tables'

export type FrameKind = 'virtual' | 'revoked'

const SCOPE = 'frame-kind'

function key(frameId: string): string {
  return `${SCOPE}:${frameId}`
}

/** Mark a document created without an enrolled device as an explicit virtual frame. */
export async function setFrameKind(frameId: string, kind: FrameKind): Promise<void> {
  const table = getTables().syncCheckpoints
  const now = new Date()
  await getDb()
    .insert(table)
    .values({ id: key(frameId), scope: SCOPE, cursor: kind, updatedAt: now })
    .onConflictDoUpdate({ target: table.id, set: { cursor: kind, updatedAt: now } })
}

export async function getFrameKind(frameId: string): Promise<FrameKind | null> {
  const table = getTables().syncCheckpoints
  const [row] = await getDb()
    .select({ scope: table.scope, cursor: table.cursor })
    .from(table)
    .where(eq(table.id, key(frameId)))
    .limit(1)
  if (!row || row.scope !== SCOPE) return null
  return row.cursor === 'virtual' || row.cursor === 'revoked' ? row.cursor : null
}

export async function clearFrameKind(frameId: string): Promise<void> {
  const table = getTables().syncCheckpoints
  await getDb().delete(table).where(eq(table.id, key(frameId)))
}
