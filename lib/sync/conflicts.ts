import { getDb } from '@/lib/db'
import { getTables } from '@/lib/db/tables'
import { nanoid } from 'nanoid'
import { and, eq } from 'drizzle-orm'

export async function recordConflict(input: {
  instanceId: string
  entityType: string
  entityId: string
  localRevision: number
  remoteRevision: number
  localPayload?: unknown
  remotePayload?: unknown
  status?: 'open' | 'rejected'
  createdAt?: Date
}) {
  const db = getDb()
  const { syncConflicts } = getTables()
  const row = {
    id: nanoid(12),
    instanceId: input.instanceId,
    entityType: input.entityType,
    entityId: input.entityId,
    localRevision: input.localRevision,
    remoteRevision: input.remoteRevision,
    localPayload: input.localPayload ?? null,
    remotePayload: input.remotePayload ?? null,
    status: input.status ?? 'open',
    createdAt: input.createdAt ?? new Date(),
  }
  await db.insert(syncConflicts).values(row)
  return row
}

export async function listConflicts(instanceId?: string) {
  const db = getDb()
  const { syncConflicts } = getTables()
  if (instanceId) {
    return db.select().from(syncConflicts).where(eq(syncConflicts.instanceId, instanceId))
  }
  return db.select().from(syncConflicts)
}

/** Bulk-discard every rejected (never-delivered) conflict on the console. */
export async function discardRejectedConflicts(): Promise<number> {
  const db = getDb()
  const { syncConflicts } = getTables()
  const discarded = await db.update(syncConflicts)
    .set({ status: 'discarded' })
    .where(eq(syncConflicts.status, 'rejected'))
    .returning({ id: syncConflicts.id })
  return discarded.length
}

export async function resolveConflict(id: string, resolution: 'local' | 'remote' | 'discard', appliedBy?: string) {
  const db = getDb()
  const { syncConflicts } = getTables()
  if (resolution === 'discard') {
    // Only rejected (never-delivered) changes are discardable. Claiming the
    // row atomically keeps a retry or another click from applying it twice.
    const [conflict] = await db.update(syncConflicts)
      .set({ status: 'discarded' })
      .where(and(eq(syncConflicts.id, id), eq(syncConflicts.status, 'rejected')))
      .returning()
    return conflict ? { ...conflict, status: 'discarded' as const } : null
  }
  // Claim the open row before applying its payload. Conflict reuse in
  // handlePush only updates rows that are still open, so a stale push that
  // arrives after this claim opens its own conflict instead of changing the
  // payload this resolution already read.
  const [conflict] = await db.update(syncConflicts)
    .set({ status: 'resolving' })
    .where(and(eq(syncConflicts.id, id), eq(syncConflicts.status, 'open')))
    .returning()
  if (!conflict) return null
  try {
    const { frameDocuments } = getTables()
    const [doc] = await db.select().from(frameDocuments).where(eq(frameDocuments.identifier, conflict.entityId))
    if (resolution === 'local') {
      // The instance's version wins: write its payload as the authoritative
      // document content and bump the revision so peers pull it.
      if (doc) {
        await db.update(frameDocuments)
          .set({ data: conflict.localPayload, updatedAt: new Date(), revision: (doc.revision ?? 1) + 1, updatedBy: appliedBy ?? 'conflict-resolution' })
          .where(eq(frameDocuments.identifier, conflict.entityId))
      }
    } else {
      // 'remote' (console version wins): the doc content stands, but its
      // updatedAt may sit behind the instance's pull cursor (the conflicted
      // push never touched it), so re-touch it so the next pull re-delivers it
      // and the kiosk converges on the operator's choice (I-1).
      if (doc) {
        await db.update(frameDocuments)
          .set({ updatedAt: new Date(), updatedBy: appliedBy ?? 'conflict-resolution' })
          .where(eq(frameDocuments.identifier, conflict.entityId))
      }
    }
    await db.update(syncConflicts).set({ status: resolution }).where(eq(syncConflicts.id, id))
    return { ...conflict, status: resolution }
  } catch (e) {
    try {
      await db.update(syncConflicts).set({ status: 'open' }).where(and(eq(syncConflicts.id, id), eq(syncConflicts.status, 'resolving')))
    } catch {}
    throw e
  }
}
