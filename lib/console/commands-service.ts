import { and, desc, eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { getDb } from '@/lib/db'
import { getTables } from '@/lib/db/tables'
import type { InstanceAction, InstanceCommandRecord, InstanceCommandStatus } from './telemetry-types'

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
    completedAt: toIso(row.completedAt),
    result: (row.result as InstanceCommandRecord['result']) ?? null,
    error: row.error ?? null,
  }
}

export async function queueInstanceCommand(
  instanceId: string,
  action: InstanceAction,
  createdBy: string,
  payload?: Record<string, unknown>,
): Promise<InstanceCommandRecord> {
  const db = getDb()
  const tables = getTables()
  const id = nanoid(16)
  const now = new Date()

  await db.insert(tables.instanceCommands).values({
    id,
    instanceId,
    action,
    payload: payload ?? null,
    status: 'pending',
    createdBy,
    createdAt: now,
  })

  return {
    id,
    instanceId,
    action,
    payload: payload ?? null,
    status: 'pending',
    createdBy,
    createdAt: now.toISOString(),
    dispatchedAt: null,
    completedAt: null,
    result: null,
    error: null,
  }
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

export async function claimPendingCommands(instanceId: string): Promise<InstanceCommandRecord[]> {
  const db = getDb()
  const tables = getTables()
  const rows = await db
    .select()
    .from(tables.instanceCommands)
    .where(and(eq(tables.instanceCommands.instanceId, instanceId), eq(tables.instanceCommands.status, 'pending')))
    .orderBy(tables.instanceCommands.createdAt)
    .limit(10)

  if (!rows.length) return []

  const now = new Date()
  for (const row of rows) {
    await db
      .update(tables.instanceCommands)
      .set({ status: 'running', dispatchedAt: now })
      .where(and(eq(tables.instanceCommands.id, row.id), eq(tables.instanceCommands.status, 'pending')))
  }

  return rows.map((r) => ({ ...mapCommandRow(r), status: 'running', dispatchedAt: now.toISOString() }))
}

export async function recordCommandResult(
  instanceId: string,
  commandId: string,
  status: 'running' | 'completed' | 'failed',
  result?: InstanceCommandRecord['result'],
  error?: string,
): Promise<boolean> {
  const db = getDb()
  const tables = getTables()
  const [existing] = await db
    .select()
    .from(tables.instanceCommands)
    .where(and(eq(tables.instanceCommands.id, commandId), eq(tables.instanceCommands.instanceId, instanceId)))
    .limit(1)

  if (!existing) return false

  const now = new Date()
  await db
    .update(tables.instanceCommands)
    .set({
      status,
      completedAt: status === 'running' ? null : now,
      result: result ?? existing.result ?? null,
      error: error ?? null,
    })
    .where(eq(tables.instanceCommands.id, commandId))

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

  return true
}

export async function cancelInstanceCommand(instanceId: string, commandId: string): Promise<'cancelled' | 'not_found' | 'not_pending'> {
  const db = getDb()
  const tables = getTables()
  const [existing] = await db
    .select()
    .from(tables.instanceCommands)
    .where(and(eq(tables.instanceCommands.id, commandId), eq(tables.instanceCommands.instanceId, instanceId)))
    .limit(1)

  if (!existing) return 'not_found'
  if (existing.status !== 'pending') return 'not_pending'

  await db
    .update(tables.instanceCommands)
    .set({ status: 'cancelled', completedAt: new Date() })
    .where(and(eq(tables.instanceCommands.id, commandId), eq(tables.instanceCommands.status, 'pending')))

  return 'cancelled'
}
