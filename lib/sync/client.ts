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
    queuedAt: p.createdAt.toISOString(),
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
    try {
      const { canvasStateSchema } = await import('@/lib/canvas/schema')
      const { applyRemoteCanvasState } = await import('@/lib/canvas/state-store')
      const rawState = data.canvas.state ?? null
      if (rawState === null) {
        await applyRemoteCanvasState(config.instanceId, data.canvas.revision, null)
      } else {
        const parsed = canvasStateSchema.safeParse(rawState)
        if (parsed.success) {
          await applyRemoteCanvasState(config.instanceId, data.canvas.revision, parsed.data)
        } else {
          console.error('rejected remote canvas state:', parsed.error.issues[0]?.message ?? 'invalid state')
        }
      }
    } catch (e: unknown) {
      console.error('remote canvas state apply failed:', e)
    }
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

const FLEET_REQUEST_TIMEOUT_MS = 10_000
const REMOTE_COMMAND_TIMEOUT_MS = 60_000
const RESULT_RETRY_BASE_MS = 1_000
const RESULT_RETRY_MAX_MS = 60_000

type SyncCommand = {
  id: string
  action: import('@/lib/console/telemetry-types').InstanceAction
  payload?: Record<string, unknown> | null
  dispatchedAt?: string | null
}

type CommandResultBody = {
  status: 'running' | 'completed' | 'failed'
  result?: { ok: boolean; summary: string; stdout?: string; stderr?: string; data?: Record<string, unknown> }
  error?: string
}

type PendingResult = {
  body: CommandResultBody
  attempts: number
  nextAttemptAt: number
}

const pendingResults = new Map<string, PendingResult>()
const DISRUPTIVE_ACTIONS = new Set<SyncCommand['action']>(['app_restart', 'device_reboot', 'app_update_apply'])

async function postJson<T>(config: SyncConfig, path: string, body: unknown): Promise<{ ok: boolean; status: number; body: T | null }> {
  const res = await fetch(`${config.endpoint.replace(/\/$/, '')}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.token}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(FLEET_REQUEST_TIMEOUT_MS),
  }).catch(() => null)
  if (!res) return { ok: false, status: 0, body: null }
  const text = await res.text().catch(() => '')
  let parsed: T | null = null
  try { parsed = text ? JSON.parse(text) as T : null } catch { parsed = null }
  return { ok: res.ok, status: res.status, body: parsed }
}

function resultRetryDelay(attempts: number): number {
  return Math.min(RESULT_RETRY_MAX_MS, RESULT_RETRY_BASE_MS * 2 ** Math.max(0, attempts - 1))
}

async function flushPendingResults(config: SyncConfig): Promise<void> {
  for (const [id, pending] of pendingResults) {
    if (pending.nextAttemptAt > Date.now()) continue
    try {
      const res = await postJson(config, `/api/sync/commands/${encodeURIComponent(id)}/result`, pending.body)
      if (res.ok || res.status === 409 || (res.status >= 400 && res.status < 500)) {
        pendingResults.delete(id)
        continue
      }
    } catch {
      // Retry on the next sync cycle.
    }
    pending.attempts += 1
    pending.nextAttemptAt = Date.now() + resultRetryDelay(pending.attempts)
  }
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), timeoutMs)
  })
  try {
    return await Promise.race([promise, timeout])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export type SyncCycleOutcome =
  | { status: 'completed'; cursor: string | null }
  | { status: 'skipped' }

export async function reportTelemetryAndRunCommands(config: SyncConfig): Promise<void> {
  try {
    await flushPendingResults(config)
    const { collectFrameTelemetry } = await import('@/lib/kiosk/telemetry')
    const { executeRemoteCommand } = await import('@/lib/kiosk/remote-commands')
    const telemetry = await collectFrameTelemetry()

    const telemetryRes = await postJson<{ pendingCommands?: SyncCommand[] }>(config, '/api/sync/telemetry', telemetry)
    if (!telemetryRes.ok) return
    const commands = Array.isArray(telemetryRes.body?.pendingCommands) ? telemetryRes.body.pendingCommands : []
    if (!commands.length) return

    const deliveries = commands
      .filter((c) => typeof c.id === 'string' && typeof c.dispatchedAt === 'string')
      .map((c) => ({ id: c.id, dispatchedAt: c.dispatchedAt as string }))
    if (!deliveries.length) return
    const ack = await postJson<{ accepted?: string[] }>(config, '/api/sync/commands/delivery', { commands: deliveries })
    if (!ack.ok) return
    const accepted = new Set(Array.isArray(ack.body?.accepted) ? ack.body.accepted : [])
    const acceptedCommands = commands.filter((c) => accepted.has(c.id))
    // Reboots, restarts and updates go last so their results cannot delay
    // delivery of results from earlier commands in the same batch.
    const ordered = [
      ...acceptedCommands.filter((c) => !DISRUPTIVE_ACTIONS.has(c.action)),
      ...acceptedCommands.filter((c) => DISRUPTIVE_ACTIONS.has(c.action)),
    ]

    for (const cmd of ordered) {
      let outcome: NonNullable<CommandResultBody['result']> | undefined
      let status: 'completed' | 'failed' = 'completed'
      let errorMsg: string | undefined
      try {
        outcome = await withTimeout(
          executeRemoteCommand(cmd),
          REMOTE_COMMAND_TIMEOUT_MS,
          `remote command timed out after ${REMOTE_COMMAND_TIMEOUT_MS}ms`,
        )
        if (!outcome.ok) status = 'failed'
      } catch (err: unknown) {
        status = 'failed'
        errorMsg = err instanceof Error ? err.message : String(err)
        outcome = { ok: false, summary: errorMsg }
      }
      const body: CommandResultBody = { status, result: outcome, error: errorMsg }
      const resultRes = await postJson(config, `/api/sync/commands/${encodeURIComponent(cmd.id)}/result`, body)
      const terminal = resultRes.ok || (resultRes.status >= 400 && resultRes.status < 500)
      if (!terminal) {
        pendingResults.set(cmd.id, { body, attempts: 1, nextAttemptAt: Date.now() + resultRetryDelay(1) })
      }
    }
  } catch {
    // Telemetry & remote commands must never break core config sync
  }
}

export async function runSyncCycle(
  config: SyncConfig,
  checkpoint?: string,
  options?: { skipTelemetry?: boolean },
): Promise<SyncCycleOutcome> {
  if (running) return { status: 'skipped' }
  running = true
  try {
    const { reconcileSyncState } = await import('./reconcile')
    await reconcileSyncState(config.instanceId)
    await pushPending(config)
    const since = checkpoint ?? await loadCheckpoint(config.instanceId)
    const cursor = await pullRemote(config, since, false, await canvasPullOptions(config.instanceId))
    if (cursor) await saveCheckpoint(config.instanceId, cursor)
    lastSyncAt = new Date().toISOString()
    lastError = null
    return { status: 'completed', cursor: cursor ?? null }
  } catch (e: unknown) {
    lastError = e instanceof Error ? e.message : String(e)
    throw e
  } finally {
    // Fleet reporting runs after the guard is released so sync_now can start
    // a fresh cycle and command work cannot block configuration sync. Awaiting
    // it keeps telemetry from leaking past the caller's cycle.
    running = false
    if (!options?.skipTelemetry) {
      await reportTelemetryAndRunCommands(config)
    }
  }
}
