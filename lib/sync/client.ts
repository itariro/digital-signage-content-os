import { getDatabaseMode } from '@/lib/db/mode'
import { getPending, markInflight, markDone, markFailed, markConflict, conflictCount, pendingCount } from './queue'
import { API_VERSION } from './compat'
import { localFrameId } from './ids'
import type { CanvasAssetPayload, SyncPullOptions } from './types'

export interface SyncConfig {
  endpoint: string
  token: string
  instanceId: string
}

let lastSyncAt: string | null = null
let lastError: string | null = null
let running = false

export function getSyncState() {
  return { lastSyncAt, lastError, running }
}

async function loadCheckpoint(instanceId: string): Promise<string | undefined> {
  const { getDb } = await import('@/lib/db')
  const { getTables } = await import('@/lib/db/tables')
  const { eq } = await import('drizzle-orm')
  const db = getDb()
  const { syncCheckpoints } = getTables()
  const [row] = await db.select().from(syncCheckpoints).where(eq(syncCheckpoints.id, instanceId))
  return row?.cursor ?? undefined
}

async function saveCheckpoint(instanceId: string, cursor: string) {
  const { getDb } = await import('@/lib/db')
  const { getTables } = await import('@/lib/db/tables')
  const db = getDb()
  const { syncCheckpoints } = getTables()
  const now = new Date()
  await db.insert(syncCheckpoints)
    .values({ id: instanceId, scope: 'pull', cursor, updatedAt: now })
    .onConflictDoUpdate({ target: syncCheckpoints.id, set: { cursor, updatedAt: now } })
}

export async function pushPending(config: SyncConfig) {
  const pending = await getPending()
  if (!pending.length) return
  await markInflight(pending.map((p) => p.id))
  const changes = pending.map((p) => ({
    idempotencyKey: p.idempotencyKey,
    entityType: p.entityType,
    entityId: p.entityId,
    operation: p.operation,
    payload: p.payload,
    baseRevision: p.baseRevision ?? undefined,
  }))
  try {
    const res = await fetch(`${config.endpoint.replace(/\/$/, '')}/api/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.token}` },
      body: JSON.stringify({ instanceId: config.instanceId, apiVersion: API_VERSION, changes }),
    })
    if (!res.ok) throw new Error(`push failed: ${res.status}`)
    const data = await res.json()
    const accepted = new Set(data.accepted ?? [])
    const doneIds = pending.filter((p) => accepted.has(p.idempotencyKey)).map((p) => p.id)
    await markDone(doneIds)
    for (const c of data.conflicts ?? []) {
      const item = pending.find((p) => p.idempotencyKey === c.idempotencyKey)
      // Terminal 'conflict' state: kept for visibility, retried only after
      // resolution — never markFailed, which would retry forever with a key
      // the server will keep refusing.
      if (item) await markConflict(item.id, `conflict: remote revision ${c.remoteRevision}`)
    }
    for (const r of data.rejected ?? []) {
      const item = pending.find((p) => p.idempotencyKey === r.idempotencyKey)
      if (item) await markConflict(item.id, `rejected: ${r.reason}`)
    }
  } catch (e: unknown) {
    lastError = e instanceof Error ? e.message : String(e)
    for (const p of pending) await markFailed(p.id, lastError)
    throw e
  }
}

export async function pullRemote(config: SyncConfig, since?: string, retried = false, options: SyncPullOptions = {}) {
  const { getCanvasState } = await import('@/lib/canvas/state-store')
  const { getDisplayReport } = await import('@/lib/canvas/reporter')
  const { getCanvasClock, recordClockSample } = await import('@/lib/canvas/clock-service')
  const { sampleFrom } = await import('@/lib/canvas/clock')

  const local = await getCanvasState(config.instanceId)
  const report = getDisplayReport(config.instanceId)
  const clock = getCanvasClock()

  const url = new URL(`${config.endpoint.replace(/\/$/, '')}/api/sync/pull`)
  url.searchParams.set('instanceId', config.instanceId)
  if (since) url.searchParams.set('since', since)
  url.searchParams.set('apiVersion', API_VERSION)
  url.searchParams.set('cvRev', String(local?.revision ?? 0))
  if (options.caHave?.length) url.searchParams.set('caHave', options.caHave.join(','))
  if (options.canvasAssetRefs?.length) {
    url.searchParams.set('canvasAssetRefs', options.canvasAssetRefs.join(','))
  }
  if (report?.appliedRevision !== null && report?.appliedRevision !== undefined) url.searchParams.set('cvApplied', String(report.appliedRevision))
  if (report?.viewportW !== null && report?.viewportW !== undefined) url.searchParams.set('vw', String(report.viewportW))
  if (report?.viewportH !== null && report?.viewportH !== undefined) url.searchParams.set('vh', String(report.viewportH))
  if (report?.fpsAvg !== null && report?.fpsAvg !== undefined) url.searchParams.set('fps', String(report.fpsAvg))
  if (clock.source === 'console') {
    url.searchParams.set('cvOff', String(clock.offsetMs))
    url.searchParams.set('cvUnc', String(clock.uncertaintyMs))
  }

  const t0 = Date.now()
  const res = await fetch(url.toString(), { headers: { Authorization: `Bearer ${config.token}` } })
  const t1 = Date.now()
  if (res.status === 410 && !retried) {
    return pullRemote(config, undefined, true, options)
  }
  if (!res.ok) throw new Error(`pull failed: ${res.status}`)
  const data = await res.json()

  for (const asset of (data.canvasAssets ?? []) as CanvasAssetPayload[]) {
    const { putCanvasAsset } = await import('@/lib/canvas/assets')
    await putCanvasAsset({ hash: asset.hash, mime: asset.mime, bytes: Buffer.from(asset.dataBase64, 'base64') })
  }

  if (typeof data.serverTime === 'number') {
    const sample = sampleFrom(t0, t1, data.serverTime)
    recordClockSample(sample)
  }
  if (data.canvas && typeof data.canvas.revision === 'number') {
    const { canvasStateSchema } = await import('@/lib/canvas/schema')
    const { applyRemoteCanvasState } = await import('@/lib/canvas/state-store')
    const remoteState = data.canvas.state === null ? null : canvasStateSchema.parse(data.canvas.state ?? null)
    await applyRemoteCanvasState(config.instanceId, data.canvas.revision, remoteState)
  }

  const { mutateStore } = await import('@/lib/store')
  for (const c of data.changes ?? []) {
    if (c.entityType === 'frame_document' && c.operation === 'upsert') {
      await mutateStore(() => c.payload as import('@/lib/types').FrameStore, localFrameId(c.entityId), { source: 'remote', revision: c.revision })
    }
  }
  // Console-resolved conflicts retire the instance's terminal queue rows.
  for (const rc of data.resolvedConflicts ?? []) {
    const { discardConflictsFor } = await import('./queue')
    await discardConflictsFor(rc.entityId)
  }
  return data.cursor as string
}

export async function canvasPullOptions(instanceId: string): Promise<SyncPullOptions> {
  const { listCanvasAssets, canvasAssetHashesPresent, collectCanvasAssetRefs } = await import('@/lib/canvas/assets')
  const { getCanvasState } = await import('@/lib/canvas/state-store')
  // The registry can outlive a GC-deleted file. A stale row must not tell the
  // server that the frame already has the asset.
  const present = canvasAssetHashesPresent()
  const caHave = (await listCanvasAssets())
    .map((record) => record.hash)
    .filter((hash) => present.has(hash))
  const state = await getCanvasState(instanceId)
  const refs = new Set<string>()
  collectCanvasAssetRefs(state?.data.active, refs)
  collectCanvasAssetRefs(state?.data.pending, refs)
  const canvasAssetRefs = Array.from(refs).map((hash) => `canvas-asset:${hash}`)
  return { caHave, canvasAssetRefs }
}

export async function reportTelemetryAndRunCommands(config: SyncConfig): Promise<void> {
  try {
    const { collectFrameTelemetry } = await import('@/lib/kiosk/telemetry')
    const { executeRemoteCommand } = await import('@/lib/kiosk/remote-commands')
    const telemetry = await collectFrameTelemetry()
    const base = config.endpoint.replace(/\/$/, '')
    const res = await fetch(`${base}/api/sync/telemetry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.token}` },
      body: JSON.stringify(telemetry),
    })
    if (!res.ok) return
    const data = (await res.json().catch(() => null)) as { pendingCommands?: Array<{ id: string; action: import('@/lib/console/telemetry-types').InstanceAction; payload?: Record<string, unknown> | null }> } | null
    const commands = Array.isArray(data?.pendingCommands) ? data.pendingCommands : []
    for (const cmd of commands) {
      let outcome
      let status: 'completed' | 'failed' = 'completed'
      let errorMsg: string | undefined
      try {
        outcome = await executeRemoteCommand(cmd)
        if (!outcome.ok) status = 'failed'
      } catch (err: unknown) {
        status = 'failed'
        errorMsg = err instanceof Error ? err.message : String(err)
      }
      await fetch(`${base}/api/sync/commands/${encodeURIComponent(cmd.id)}/result`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.token}` },
        body: JSON.stringify({ status, result: outcome, error: errorMsg }),
      }).catch(() => {})
    }
  } catch {
    // Telemetry & remote commands must never break core config sync
  }
}

export async function runSyncCycle(config: SyncConfig, checkpoint?: string, options?: { skipTelemetry?: boolean }) {
  if (running) return
  running = true
  try {
    await pushPending(config)
    const since = checkpoint ?? await loadCheckpoint(config.instanceId)
    const cursor = await pullRemote(config, since, false, await canvasPullOptions(config.instanceId))
    if (cursor) await saveCheckpoint(config.instanceId, cursor)
    lastSyncAt = new Date().toISOString()
    lastError = null
    if (!options?.skipTelemetry) {
      await reportTelemetryAndRunCommands(config)
    }
    return cursor
  } catch (e: unknown) {
    lastError = e instanceof Error ? e.message : String(e)
    throw e
  } finally {
    running = false
  }
}
