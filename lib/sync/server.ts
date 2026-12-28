import { and, eq, gt } from 'drizzle-orm'
import { getDb, type Database } from '@/lib/db'
import { getDatabaseMode } from '@/lib/db/mode'
import { getTables } from '@/lib/db/tables'
import { getCanvasState, recordCanvasReport } from '@/lib/canvas/state-store'
import { collectCanvasAssetRefs, getCanvasAsset, listCanvasAssets } from '@/lib/canvas/assets'
import { recordConflict } from './conflicts'
import type { SyncPullOptions } from './types'

export interface PushChange {
  idempotencyKey: string
  entityType: string
  entityId: string
  operation: 'upsert' | 'delete'
  payload?: unknown
  baseRevision?: number
  queuedAt?: string
}

export interface PushOutcome {
  accepted: string[]
  conflicts: Array<{ idempotencyKey: string; entityType: string; entityId: string; localRevision: number; remoteRevision: number }>
  rejected: Array<{ idempotencyKey: string; entityId: string; reason: string }>
}

export interface PullOutcome {
  changes: Array<{ entityType: string; entityId: string; operation: 'upsert'; payload: unknown; revision: number; updatedAt: string }>
  cursor: string
  expired?: boolean
  resolvedConflicts: Array<{ entityId: string; resolution: string }>
  serverTime: number
  canvas?: { revision: number; state: import('@/lib/types').CanvasState | null }
  canvasAssets?: Array<{ hash: string; mime: string; dataBase64: string }>
}

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000

/** The SYNC_SECRET dev bearer ('dev-instance') sees everything outside production. */
function isDevBypass(authedInstanceId: string): boolean {
  return authedInstanceId === 'dev-instance' && process.env.NODE_ENV !== 'production'
}

/**
 * A kiosk instance manages EXACTLY ONE frame: its own document, keyed by the
 * instance id (the local home frame is translated to this id at the sync
 * boundary, lib/sync/ids.ts). Multi-frame lives on the console side — one
 * instance per screen. Stray writes are rejected AND recorded (below) so no
 * queue row can park invisibly.
 */
export function canWriteEntity(authedInstanceId: string, entityId: string): boolean {
  if (isDevBypass(authedInstanceId)) return true
  return entityId === authedInstanceId
}

function changeQueuedAt(change: PushChange): Date | null {
  if (typeof change.queuedAt !== 'string') return null
  const ms = Date.parse(change.queuedAt)
  return Number.isFinite(ms) ? new Date(ms) : null
}

function shouldReplaceConflict(
  existing: { localRevision: number; createdAt: Date },
  localRevision: number,
  queuedAt: Date | null,
): boolean {
  if (localRevision !== existing.localRevision) return localRevision > existing.localRevision
  if (!queuedAt) return false
  return queuedAt.getTime() > new Date(existing.createdAt).getTime()
}

async function recordStaleConflict(input: {
  instanceId: string
  entityType: string
  entityId: string
  localRevision: number
  remoteRevision: number
  localPayload: unknown
  remotePayload: unknown
  queuedAt: Date | null
}): Promise<{ localRevision: number; remoteRevision: number }> {
  const db = getDb()
  const tables = getTables()
  const openRows = () => db.select().from(tables.syncConflicts).where(and(
    eq(tables.syncConflicts.instanceId, input.instanceId),
    eq(tables.syncConflicts.entityId, input.entityId),
    eq(tables.syncConflicts.status, 'open'),
  ))
  for (let attempt = 0; attempt < 5; attempt++) {
    const open = (await openRows())
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0]
    if (!open) {
      const created = await recordConflict({
        instanceId: input.instanceId,
        entityType: input.entityType,
        entityId: input.entityId,
        localRevision: input.localRevision,
        remoteRevision: input.remoteRevision,
        localPayload: input.localPayload,
        remotePayload: input.remotePayload,
        createdAt: input.queuedAt ?? undefined,
      })
      return { localRevision: created.localRevision, remoteRevision: created.remoteRevision }
    }
    if (!shouldReplaceConflict(open, input.localRevision, input.queuedAt)) {
      return { localRevision: open.localRevision, remoteRevision: open.remoteRevision }
    }
    const openTime = new Date(open.createdAt)
    const nextTime = input.queuedAt && input.queuedAt.getTime() > openTime.getTime() ? input.queuedAt : openTime
    const updated = await db.update(tables.syncConflicts)
      .set({
        localRevision: input.localRevision,
        remoteRevision: input.remoteRevision,
        localPayload: input.localPayload ?? null,
        remotePayload: input.remotePayload ?? null,
        createdAt: nextTime,
      })
      .where(and(
        eq(tables.syncConflicts.id, open.id),
        eq(tables.syncConflicts.status, 'open'),
        eq(tables.syncConflicts.localRevision, open.localRevision),
        eq(tables.syncConflicts.createdAt, open.createdAt),
      ))
      .returning({ id: tables.syncConflicts.id })
    if (updated.length) {
      return { localRevision: input.localRevision, remoteRevision: input.remoteRevision }
    }
    // Another request changed or resolved the row. Retry so this payload
    // either updates the new open conflict or opens its own.
  }
  const created = await recordConflict({
    instanceId: input.instanceId,
    entityType: input.entityType,
    entityId: input.entityId,
    localRevision: input.localRevision,
    remoteRevision: input.remoteRevision,
    localPayload: input.localPayload,
    remotePayload: input.remotePayload,
    createdAt: input.queuedAt ?? undefined,
  })
  return { localRevision: created.localRevision, remoteRevision: created.remoteRevision }
}

export async function handlePush(authedInstanceId: string, changes: PushChange[]): Promise<PushOutcome> {
  const db = getDb()
  const tables = getTables()
  const accepted: string[] = []
  const conflicts: PushOutcome['conflicts'] = []
  const rejected: PushOutcome['rejected'] = []

  for (const c of changes) {
    // Ownership first: a foreign entity is rejected and its idempotency key
    // is NOT burned, so a legitimate owner can still use it later.
    if (!canWriteEntity(authedInstanceId, c.entityId)) {
      rejected.push({ idempotencyKey: c.idempotencyKey, entityId: c.entityId, reason: 'not_owned' })
      // Surface rejections too (C-3): otherwise a queue row parks in
      // 'conflict' with nothing visible on the console to explain it.
      if (c.entityType === 'frame_document') {
        const open = await db.select().from(tables.syncConflicts).where(eq(tables.syncConflicts.entityId, c.entityId))
        if (!open.some((r) => r.instanceId === authedInstanceId && (r.status === 'open' || r.status === 'rejected'))) {
          await recordConflict({
            instanceId: authedInstanceId,
            entityType: c.entityType,
            entityId: c.entityId,
            localRevision: c.baseRevision ?? 0,
            remoteRevision: 0,
            localPayload: c.payload,
            remotePayload: null,
            status: 'rejected',
          })
        }
      }
      continue
    }

    const existingKey = await db.select().from(tables.idempotencyKeys).where(eq(tables.idempotencyKeys.key, c.idempotencyKey))
    if (existingKey.length) {
      accepted.push(c.idempotencyKey)
      continue
    }

    let remote: (typeof tables.frameDocuments.$inferSelect) | undefined
    let remoteRev = 0
    if (c.entityType === 'frame_document' && c.operation === 'upsert') {
      const [row] = await db.select().from(tables.frameDocuments).where(eq(tables.frameDocuments.identifier, c.entityId))
      remote = row
      remoteRev = row?.revision ?? 0
      // Conflict only on genuine divergence: the client declares the revision
      // its edit builds on and the console must not have moved beyond it.
      // Clients without a baseRevision push authoritatively (legacy/dev).
      if (row && c.baseRevision !== undefined && remoteRev > c.baseRevision) {
        // One open conflict per instance/entity: a client retrying the same
        // stale edit reuses the existing conflict instead of opening a
        // duplicate. A newer edit replaces the snapshot, while an older retry
        // leaves the newer snapshot in place.
        const cf = await recordStaleConflict({
          instanceId: authedInstanceId,
          entityType: c.entityType,
          entityId: c.entityId,
          localRevision: c.baseRevision,
          remoteRevision: remoteRev,
          localPayload: c.payload,
          remotePayload: row.data,
          queuedAt: changeQueuedAt(c),
        })
        conflicts.push({ idempotencyKey: c.idempotencyKey, entityType: c.entityType, entityId: c.entityId, localRevision: cf.localRevision, remoteRevision: cf.remoteRevision })
        // Do not store the key for conflicted changes: the client must retry
        // after resolving; burning the key would silently drop the change.
        continue
      }
    }

    const now = new Date()
    // Doc write and idempotency-key insert commit together: a crash between
    // them previously left the change applied but the key unburned, so the
    // client's retry (same baseRevision) saw a bumped remote revision and
    // recorded a FALSE conflict (final review I-4). On Postgres that pairing
    // runs in a transaction; better-sqlite3 cannot suspend a transaction
    // across awaits, so the local-dev console commits statements as they go
    // (acceptable there: the console IS the app process).
    const apply = async (exec: Database) => {
      if (c.entityType === 'frame_document' && c.operation === 'upsert') {
        if (remote) {
          await exec.update(tables.frameDocuments).set({ data: c.payload, updatedAt: now, revision: remoteRev + 1 }).where(eq(tables.frameDocuments.identifier, c.entityId))
        } else {
          await exec.insert(tables.frameDocuments).values({
            id: c.entityId, identifier: c.entityId, name: (c.payload as { name?: string } | undefined)?.name ?? c.entityId,
            data: c.payload, createdAt: now, updatedAt: now, revision: 1,
          })
        }
      } else if (c.entityType === 'frame_document' && c.operation === 'delete') {
        await exec.delete(tables.frameDocuments).where(eq(tables.frameDocuments.identifier, c.entityId))
      }
      await exec.insert(tables.idempotencyKeys).values({ key: c.idempotencyKey, createdAt: new Date() })
    }
    try {
      if (getDatabaseMode() === 'postgres') {
        await db.transaction(async (tx) => apply(tx))
      } else {
        await apply(db)
      }
      accepted.push(c.idempotencyKey)
    } catch (e: unknown) {
      console.error('sync apply failed for change', c.idempotencyKey, e)
      rejected.push({ idempotencyKey: c.idempotencyKey, entityId: c.entityId, reason: 'apply_error' })
    }
  }

  return { accepted, conflicts, rejected }
}

/**
 * Pull only the requesting instance's own document, filtered server-side.
 * `since` is an ISO timestamp cursor; beyond 7 days the console can no longer
 * guarantee completeness and signals `expired` so the client does a full resync.
 */
export async function handlePull(
  authedInstanceId: string,
  since?: string,
  options: SyncPullOptions = {},
): Promise<PullOutcome> {
  const db = getDb()
  const tables = getTables()

  let sinceDate: Date | null = null
  if (since) {
    const parsed = new Date(since)
    if (!Number.isNaN(parsed.getTime())) {
      if (Date.now() - parsed.getTime() > SEVEN_DAYS_MS) {
        return { changes: [], cursor: new Date().toISOString(), expired: true, resolvedConflicts: [], serverTime: Date.now() }
      }
      sinceDate = parsed
    }
  }

  const conditions = []
  if (!isDevBypass(authedInstanceId)) conditions.push(eq(tables.frameDocuments.identifier, authedInstanceId))
  if (sinceDate) conditions.push(gt(tables.frameDocuments.updatedAt, sinceDate))
  const rows = conditions.length
    ? await db.select().from(tables.frameDocuments).where(and(...conditions))
    : await db.select().from(tables.frameDocuments)

  const changes = rows.map((r) => ({
    entityType: 'frame_document',
    entityId: r.identifier,
    operation: 'upsert' as const,
    payload: r.data,
    revision: r.revision ?? 1,
    updatedAt: new Date(r.updatedAt).toISOString(),
  }))

  const latest = changes.reduce((acc: number, c) => Math.max(acc, new Date(c.updatedAt).getTime()), 0)
  const cursor = latest ? new Date(latest).toISOString() : new Date().toISOString()

  let resolvedConflicts: PullOutcome['resolvedConflicts'] = []
  try {
    const resolved = await db.select().from(tables.syncConflicts).where(eq(tables.syncConflicts.instanceId, authedInstanceId))
    resolvedConflicts = resolved
      .filter((c) => c.status === 'local' || c.status === 'remote' || c.status === 'discarded')
      .map((c) => ({ entityId: c.entityId, resolution: c.status }))
  } catch (e: unknown) {
    console.error('resolved conflict scan failed:', e)
  }

  if (options.report && getDatabaseMode() === 'postgres') {
    try {
      await recordCanvasReport(authedInstanceId, options.report)
    } catch (e: unknown) {
      console.error('canvas report write failed:', e)
    }
  }

  let canvas: PullOutcome['canvas']
  try {
    const row = await getCanvasState(authedInstanceId)
    const cvRev = Math.max(0, Math.floor(options.cvRev ?? 0))
    if (row && row.revision !== cvRev) canvas = { revision: row.revision, state: row.data }
    else if (!row && cvRev > 0) canvas = { revision: 0, state: null }
  } catch (e: unknown) {
    console.error('canvas state read failed:', e)
  }

  const have = new Set(options.caHave ?? [])
  const wanted = new Set<string>()
  const refs = options.canvasAssetRefs?.length
    ? options.canvasAssetRefs.map((ref) => ref)
    : [
        ...Array.from(collectCanvasAssetRefs(changes.map((change) => change.payload))),
        ...Array.from(collectCanvasAssetRefs(canvas?.state ?? null)),
      ]
  if (canvas?.state) {
    for (const ref of collectCanvasAssetRefs(canvas.state)) refs.push(`canvas-asset:${ref}`)
  }
  for (const ref of refs) {
    const hash = ref.startsWith('canvas-asset:') ? ref.slice('canvas-asset:'.length) : ref
    if (/^[a-f0-9]{64}$/.test(hash) && !have.has(hash)) wanted.add(hash)
  }
  let canvasAssets: PullOutcome['canvasAssets']
  if (wanted.size > 0) {
    const records = await listCanvasAssets()
    canvasAssets = records
      .filter((record) => wanted.has(record.hash))
      .map((record) => {
        const bytes = getCanvasAsset(record.hash)
        if (!bytes) return null
        return { hash: record.hash, mime: record.mime, dataBase64: bytes.toString('base64') }
      })
      .filter((item): item is { hash: string; mime: string; dataBase64: string } => item !== null)
    if (canvasAssets.length === 0) canvasAssets = undefined
  }

  return {
    changes, cursor, resolvedConflicts, serverTime: Date.now(),
    ...(canvas ? { canvas } : {}),
    ...(canvasAssets ? { canvasAssets } : {}),
  }
}
