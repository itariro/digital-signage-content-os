import { and, desc, eq, isNotNull, isNull, lt, or } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { getDb } from '@/lib/db'
import { getTables } from '@/lib/db/tables'
import type { InstanceAction, InstanceCommandRecord, InstanceCommandStatus } from './telemetry-types'

// A claim without a delivery acknowledgement is a lease, not a delivery.
// After the lease expires another telemetry request may claim the command.
export const COMMAND_CLAIM_LEASE_MS = 2 * 60 * 1000
// Acknowledged commands are never re-run. A missing result becomes failed with
// an explicit "may have executed" error instead of being dispatched again.
export const COMMAND_RESULT_TIMEOUT_MS = 30 * 60 * 1000

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null
  const d = value instanceof Date ? value : new Date(value)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

function mapCommandRow(row: typeof import('@/lib/db/schema.pg').instanceCommands.$inferSelect): InstanceCommandRecord {
  return {
    id: row.id,
    instanceId: row.instanceId,
    action: row.action as InstanceAction,
    payload: (row.payload as Record<string, unknown> | null) ?? null,
    status: row.status as InstanceCommandStatus,
    createdBy: row.createdBy,
    createdAt: toIso(row.createdAt) ?? new Date().toISOString(),
    dispatchedAt: toIso(row.dispatchedAt),
    deliveredAt: toIso(row.deliveredAt),
    completedAt: toIso(row.completedAt),
    result: (row.result as InstanceCommandRecord['result']) ?? null,
    error: row.error ?? null,
  }
}

export async function createInstanceCommand(input: {
  instanceId: string
  action: InstanceAction
  payload?: Record<string, unknown> | null
  createdBy: string
}): Promise<InstanceCommandRecord> {
  const db = getDb()
  const tables = getTables()
  const now = new Date()
  const row = {
    id: nanoid(),
    instanceId: input.instanceId,
    action: input.action,
    payload: input.payload ?? null,
    status: 'pending',
    createdBy: input.createdBy,
    createdAt: now,
    dispatchedAt: null,
    completedAt: null,
    result: null,
    error: null,
  } as typeof import('@/lib/db/schema.pg').instanceCommands.$inferInsert

  await db.insert(tables.instanceCommands).values(row)
  return mapCommandRow({ ...row, deliveredAt: null } as typeof import('@/lib/db/schema.pg').instanceCommands.$inferSelect)
}

export async function queueInstanceCommand(
  instanceId: string,
  action: InstanceAction,
  createdBy: string,
  payload?: Record<string, unknown> | null,
): Promise<InstanceCommandRecord> {
  return createInstanceCommand({ instanceId, action, createdBy, payload })
}

export async function listInstanceCommands(instanceId: string, limit = 25): Promise<InstanceCommandRecord[]> {
  const db = getDb()
  const tables = getTables()
  const rows = await db
    .select()
    .from(tables.instanceCommands)
    .where(eq(tables.instanceCommands.instanceId, instanceId))
    .orderBy(desc(tables.instanceCommands.createdAt))
    .limit(limit)

  return rows.map(mapCommandRow)
}

/** Latest completed command for one action, independent of the display history limit. */
export async function latestCompletedInstanceCommand(
  instanceId: string,
  action: InstanceAction,
): Promise<InstanceCommandRecord | null> {
  const db = getDb()
  const c = getTables().instanceCommands
  const [row] = await db
    .select()
    .from(c)
    .where(and(
      eq(c.instanceId, instanceId),
      eq(c.action, action),
      eq(c.status, 'completed'),
      isNotNull(c.result),
    ))
    .orderBy(desc(c.createdAt))
    .limit(1)
  return row ? mapCommandRow(row) : null
}

function claimableRows(
  c: ReturnType<typeof getTables>['instanceCommands'],
  instanceId: string,
  cutoff: Date,
) {
  return and(
    eq(c.instanceId, instanceId),
    or(
      eq(c.status, 'pending'),
      and(eq(c.status, 'running'), isNull(c.deliveredAt), lt(c.dispatchedAt, cutoff)),
    ),
  )
}

export async function claimPendingCommands(
  instanceId: string,
  now = new Date(),
): Promise<InstanceCommandRecord[]> {
  const db = getDb()
  const tables = getTables()
  const c = tables.instanceCommands
  const cutoff = new Date(now.getTime() - COMMAND_CLAIM_LEASE_MS)
  const rows = await db
    .select()
    .from(c)
    .where(claimableRows(c, instanceId, cutoff))
    .orderBy(c.createdAt)
    .limit(10)

  const claimed: InstanceCommandRecord[] = []
  for (const row of rows) {
    const recovered = row.status === 'running' && row.deliveredAt === null
    const updated = await db
      .update(c)
      .set({
        status: 'running',
        dispatchedAt: now,
        ...(recovered ? { result: null, error: null } : {}),
      })
      .where(and(
        eq(c.id, row.id),
        eq(c.instanceId, instanceId),
        claimableRows(c, instanceId, cutoff),
      ))
      .returning({ id: c.id })

    if (!updated.length) continue
    claimed.push({
      ...mapCommandRow(row),
      status: 'running',
      dispatchedAt: now.toISOString(),
      deliveredAt: null,
      result: recovered ? null : mapCommandRow(row).result,
      error: recovered ? null : mapCommandRow(row).error,
    })
  }

  return claimed
}

export async function acknowledgeCommandDelivery(
  instanceId: string,
  deliveries: Array<{ id: string; dispatchedAt: string }>,
  now = new Date(),
): Promise<string[]> {
  const db = getDb()
  const c = getTables().instanceCommands
  const accepted: string[] = []

  for (const delivery of deliveries) {
    const dispatchedAt = new Date(delivery.dispatchedAt)
    if (Number.isNaN(dispatchedAt.getTime())) continue
    const updated = await db
      .update(c)
      .set({ deliveredAt: now })
      .where(and(
        eq(c.id, delivery.id),
        eq(c.instanceId, instanceId),
        eq(c.status, 'running'),
        isNull(c.deliveredAt),
        eq(c.dispatchedAt, dispatchedAt),
      ))
      .returning({ id: c.id })
    if (updated.length) accepted.push(delivery.id)
  }

  return accepted
}

/** Stale acknowledged commands are failed, never re-delivered. */
export async function recoverStaleCommands(instanceId: string, now = new Date()): Promise<number> {
  const db = getDb()
  const c = getTables().instanceCommands
  const cutoff = new Date(now.getTime() - COMMAND_RESULT_TIMEOUT_MS)
  const updated = await db
    .update(c)
    .set({
      status: 'failed',
      completedAt: now,
      error: 'Result was not reported; command may have executed',
    })
    .where(and(
      eq(c.instanceId, instanceId),
      eq(c.status, 'running'),
      isNotNull(c.deliveredAt),
      lt(c.deliveredAt, cutoff),
    ))
    .returning({ id: c.id })
  return updated.length
}

export type RecordResultOutcome = 'updated' | 'not_found' | 'conflict'

export async function recordCommandResult(
  instanceId: string,
  commandId: string,
  status: 'running' | 'completed' | 'failed',
  result?: InstanceCommandRecord['result'],
  error?: string,
): Promise<RecordResultOutcome> {
  const db = getDb()
  const tables = getTables()
  const [existing] = await db
    .select()
    .from(tables.instanceCommands)
    .where(and(eq(tables.instanceCommands.id, commandId), eq(tables.instanceCommands.instanceId, instanceId)))
    .limit(1)

  if (!existing) return 'not_found'
  if (existing.status !== 'running') return 'conflict'

  const now = new Date()
  const updated = await db
    .update(tables.instanceCommands)
    .set({
      status,
      completedAt: status === 'running' ? null : now,
      result: result ?? existing.result ?? null,
      error: error ?? null,
    })
    .where(and(
      eq(tables.instanceCommands.id, commandId),
      eq(tables.instanceCommands.instanceId, instanceId),
      eq(tables.instanceCommands.status, 'running'),
    ))
    .returning({ id: tables.instanceCommands.id })

  if (!updated.length) return 'conflict'

  // If app_update_check returned latestVersion/updateAvailable, mirror it into instance_telemetry
  if (status === 'completed' && existing.action === 'app_update_check' && result?.data) {
    const latestVersion = typeof result.data.latestVersion === 'string' ? result.data.latestVersion : null
    const updateAvailable = typeof result.data.updateAvailable === 'boolean' ? result.data.updateAvailable : undefined
    if (latestVersion !== null || updateAvailable !== undefined) {
      await db
        .update(tables.instanceTelemetry)
        .set({
          ...(latestVersion !== null ? { latestVersion } : {}),
          ...(updateAvailable !== undefined ? { updateAvailable } : {}),
          updatedAt: now,
        })
        .where(eq(tables.instanceTelemetry.instanceId, instanceId))
    }
  }

  return 'updated'
}

export async function cancelInstanceCommand(instanceId: string, commandId: string): Promise<'cancelled' | 'not_found' | 'not_pending'> {
  const db = getDb()
  const tables = getTables()
  const c = tables.instanceCommands
  const [existing] = await db
    .select()
    .from(c)
    .where(and(eq(c.id, commandId), eq(c.instanceId, instanceId)))
    .limit(1)

  if (!existing) return 'not_found'

  const updated = await db
    .update(c)
    .set({ status: 'cancelled', completedAt: new Date() })
    .where(and(
      eq(c.id, commandId),
      eq(c.instanceId, instanceId),
      or(
        eq(c.status, 'pending'),
        and(eq(c.status, 'running'), isNull(c.deliveredAt)),
      ),
    ))
    .returning({ id: c.id })

  return updated.length ? 'cancelled' : 'not_pending'
}
