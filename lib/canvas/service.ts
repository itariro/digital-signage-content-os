import { eq } from 'drizzle-orm'
import { audit } from '@/lib/audit'
import { getDb } from '@/lib/db'
import { getDatabaseMode } from '@/lib/db/mode'
import { getTables } from '@/lib/db/tables'
import type {
  Album,
  CanvasAlbum,
  CanvasConfig,
  CanvasDeployment,
  CanvasIdentify,
  CanvasState,
  FrameStore,
  Layout,
} from '@/lib/types'
import { deploymentAlbumFrom } from './composition'
import { canvasSceneSchema } from '@/lib/canvas/schema'
import { resolveGeometry, validateGeometry, canvasPhysicalIssues, type FrameScreenSize } from '@/lib/canvas/geometry'
import { ensureCanvasLibrary } from '@/lib/canvas/library'
import { leadMs } from '@/lib/canvas/lead'
import { isDisplayPresent } from '@/lib/display-presence'
import { getFrameKind } from '@/lib/frame-identity'
import { CAPABILITY_CANVAS_64, CAPABILITY_CANVAS_GRID, deviceCapabilities } from '@/lib/device-capabilities'
import {
  canvasDeploymentFloor,
  listCanvasStates,
  pruneCanvasState,
  putCanvasState,
  rememberDeploymentRevision,
} from '@/lib/canvas/state-store'
import type { CanvasStateRow } from '@/lib/canvas/state-store'

export { getCanvasStatus } from './status'
export type { CanvasStatus, CanvasStatusRowWithState, CanvasStatusState } from './status'

export type CanvasErrorCode =
  | 'E_NO_SLOTS'
  | 'E_UNASSIGNED_SLOT'
  | 'E_UNKNOWN_FRAME'
  | 'E_FRAME_IN_USE'
  | 'E_NO_ALBUM'
  | 'E_NO_SCENES'
  | 'E_OVERLAP'
  | 'E_TOO_LARGE'
  | 'E_SCENE_INVALID'
  | 'E_NOT_FOUND'
  | 'E_RELEASE_AT'
  | 'E_IDENTIFY_SECONDS'
  | 'E_MISSING_MEASUREMENTS'
  | 'E_DEVICE_OLDER'

export type CanvasFailure = {
  ok: false
  code: CanvasErrorCode
  error: string
  details?: Record<string, unknown>
}

function fail(code: CanvasErrorCode, error: string, details?: Record<string, unknown>): CanvasFailure {
  return details ? { ok: false, code, error, details } : { ok: false, code, error }
}

export type DeployMember = { slotId: string; frameId: string; marker: number }
export type SkippedMember = { frameId: string | null; slotId?: string; reason: string }
export type DeployResult = CanvasFailure | {
  ok: true
  revision: number
  effectiveAt: number
  leadMs: number
  members: DeployMember[]
  skipped: SkippedMember[]
}

export type ReleaseResult = CanvasFailure | {
  ok: true
  revision: number
  releaseAt: number
  leadMs: number
  members: DeployMember[]
  skipped: SkippedMember[]
}

export type IdentifyResult = CanvasFailure | {
  ok: true
  until: number | null
  members: DeployMember[]
  skipped: SkippedMember[]
}

type Loaded = {
  store: FrameStore
  layout: Layout
  config: CanvasConfig
}

function isFailure(value: Loaded | CanvasFailure): value is CanvasFailure {
  return 'ok' in value && value.ok === false
}

async function loadLayout(layoutId: string): Promise<Loaded | CanvasFailure> {
  const store = await ensureCanvasLibrary()
  const layout = store.layouts.find((entry) => entry.id === layoutId && entry.kind === 'canvas')
  if (!layout?.canvas) return fail('E_NOT_FOUND', 'Canvas layout not found')
  return { store, layout, config: layout.canvas }
}

async function enrolledIds(): Promise<Set<string>> {
  const tables = getTables()
  const rows = await getDb().select({ id: tables.instances.id }).from(tables.instances)
  return new Set(rows.map((row) => row.id))
}

async function frameDocumentIds(): Promise<Set<string>> {
  const tables = getTables()
  const rows = await getDb().select({ id: tables.frameDocuments.identifier }).from(tables.frameDocuments)
  return new Set(rows.map((row) => row.id))
}

function needsExtendedCapacity(config: CanvasConfig): boolean {
  return config.slots.length > 16
    || (config.arrangement === 'grid' && (config.gridColumns ?? 0) > 8)
    || (config.arrangement === 'grid' && (config.gridRows ?? 0) > 8)
    || (config.arrangement === 'grid' && config.slots.some((slot) => slot.cell !== undefined))
}

function requiredCanvasCapabilities(config: CanvasConfig): string[] {
  const required: string[] = []
  // Configured grid bounds and origin arithmetic changed in this build, so
  // authored grids need a capability newer than canvas-64. Legacy grids
  // without gridRows keep the older bounding-box behavior.
  if (config.arrangement === 'grid' && config.gridRows !== undefined) {
    required.push(CAPABILITY_CANVAS_GRID)
  }
  if (needsExtendedCapacity(config)) required.push(CAPABILITY_CANVAS_64)
  return required
}

async function missingCanvasCapability(
  ids: Set<string>,
  enrolled: Set<string>,
  capabilities: string[],
): Promise<{ frameId: string; appVersion: string | null; capability: string } | null> {
  const caps = await deviceCapabilities(ids)
  for (const frameId of ids) {
    // Virtual frames run the current browser bundle and have no kiosk
    // telemetry row to report capabilities.
    if (!enrolled.has(frameId)) continue
    const info = caps.get(frameId)
    for (const capability of capabilities) {
      if (info?.capabilities.has(capability)) continue
      return { frameId, appVersion: info?.appVersion ?? null, capability }
    }
  }
  return null
}

/** A physical member is eligible when enrolled; a virtual member also needs an explicit identity and heartbeat. */
async function frameEligibility(ids: Set<string>, nowMs: number): Promise<Map<string, { eligible: boolean; reason?: string }>> {
  const enrolled = await enrolledIds()
  const docs = await frameDocumentIds()
  const result = new Map<string, { eligible: boolean; reason?: string }>()
  for (const id of ids) {
    if (enrolled.has(id)) {
      result.set(id, { eligible: true })
      continue
    }
    if (!docs.has(id)) {
      result.set(id, { eligible: false, reason: 'unknown' })
      continue
    }
    const kind = await getFrameKind(id)
    if (kind !== 'virtual') {
      result.set(id, { eligible: false, reason: kind === 'revoked' ? 'revoked' : 'unknown' })
      continue
    }
    const present = await isDisplayPresent(id, nowMs)
    result.set(id, present ? { eligible: true } : { eligible: false, reason: 'virtual-not-present' })
  }
  return result
}

export function assertCanvasDeployable(config: CanvasConfig, frames: FrameScreenSize[]): void {
  const missing = canvasPhysicalIssues(config, frames)
  if (missing.length > 0) {
    throw new Error(`missing physical screen dimensions: ${missing.join(', ')}`)
  }
}

async function frameScreenSizes(ids: Set<string>): Promise<FrameScreenSize[]> {
  const tables = getTables()
  const rows = await getDb()
    .select({
      id: tables.frameDocuments.identifier,
      screenWidthMm: tables.frameDocuments.screenWidthMm,
      screenHeightMm: tables.frameDocuments.screenHeightMm,
    })
    .from(tables.frameDocuments)
  return rows
    .filter((row) => ids.has(row.id))
    .map((row) => ({
      id: row.id,
      screenWidthMm: row.screenWidthMm,
      screenHeightMm: row.screenHeightMm,
    }))
}

async function writeStates(updates: { instanceId: string; state: CanvasState }[]): Promise<void> {
  if (updates.length === 0) return
  if (getDatabaseMode() === 'postgres') {
    await getDb().transaction(async (tx) => {
      const table = getTables().canvasState
      for (const update of updates) {
        const [existing] = await tx.select({ revision: table.revision }).from(table)
          .where(eq(table.instanceId, update.instanceId)).limit(1)
        const rowRevision = Number(existing?.revision ?? 0) + 1
        const updatedAt = new Date()
        await tx.insert(table).values({
          instanceId: update.instanceId,
          revision: rowRevision,
          data: update.state,
          updatedAt,
        }).onConflictDoUpdate({
          target: table.instanceId,
          set: { revision: rowRevision, data: update.state, updatedAt },
        })
      }
    })
    return
  }
  // better-sqlite3 transactions are synchronous only; each write commits on its
  // own in the dev console, in the same order as the postgres loop above.
  for (const update of updates) await putCanvasState(update.instanceId, update.state)
}

async function deploymentRevisionOf(rows: CanvasStateRow[], layoutId: string): Promise<number> {
  let max = await canvasDeploymentFloor(layoutId)
  for (const row of rows) {
    if (row.data.active?.canvasId === layoutId) max = Math.max(max, row.data.active.revision)
    if (row.data.pending?.canvasId === layoutId) max = Math.max(max, row.data.pending.revision)
  }
  return max
}

function isActiveOwnership(deployment: CanvasDeployment | null, nowMs: number): boolean {
  if (!deployment) return false
  return deployment.releaseAt === null || deployment.releaseAt > nowMs
}

function stateForRow(row: CanvasStateRow | undefined): CanvasState {
  return row?.data ?? { v: 1, active: null, pending: null, identify: null }
}

/** A pending deployment that has reached its effectiveAt owns the wall. */
function promoteElapsedPending(state: CanvasState, nowMs: number): CanvasState {
  const pending = state.pending
  if (!pending || pending.effectiveAt > nowMs) return state
  if (pending.releaseAt !== null && pending.releaseAt <= nowMs) {
    return { ...state, active: null, pending: null }
  }
  return { ...state, active: pending, pending: null }
}

// Console deploys are rare and short; a single in-process queue keeps two
// concurrent operators from reading the same revision and overwriting each
// other's state writes. Postgres writes are also wrapped in a transaction.
let canvasWriteQueue: Promise<unknown> = Promise.resolve()

function serialiseCanvasWrite<T>(run: () => Promise<T>): Promise<T> {
  const result = canvasWriteQueue.then(run, run)
  canvasWriteQueue = result.then(() => undefined, () => undefined)
  return result
}

async function deployCanvasNow(input: {
  layoutId: string
  leadMs?: number
  releaseAt?: number | null
  actor: string
}): Promise<DeployResult> {
  const loaded = await loadLayout(input.layoutId)
  if (isFailure(loaded)) return loaded
  const { store, layout, config } = loaded
  const now = Date.now()
  await pruneCanvasState(now)
  const rows = await listCanvasStates()

  if (config.slots.length === 0) return fail('E_NO_SLOTS', 'Add at least one frame to the canvas')
  if (config.slots.some((slot) => slot.frameId === null)) {
    return fail('E_UNASSIGNED_SLOT', 'Every slot needs a frame before going live')
  }
  const enrolled = await enrolledIds()
  const docs = await frameDocumentIds()
  const assignedIds = new Set(config.slots.map((slot) => slot.frameId).filter((id): id is string => Boolean(id)))
  const assignedSizes = await frameScreenSizes(assignedIds)
  const missing = canvasPhysicalIssues(config, assignedSizes)
  if (missing.length > 0) {
    return fail('E_MISSING_MEASUREMENTS', `missing physical screen dimensions: ${missing.join(', ')}`, { frameIds: missing })
  }
  const eligibility = await frameEligibility(assignedIds, now)
  for (const slot of config.slots) {
    if (!slot.frameId) continue
    const member = eligibility.get(slot.frameId)
    if (!member?.eligible) {
      return fail(
        'E_UNKNOWN_FRAME',
        member?.reason === 'virtual-not-present'
          ? 'A virtual frame has no screen opening its URL yet'
          : 'A slot names a frame that is not enrolled',
        { frameId: slot.frameId, reason: member?.reason ?? 'unknown' },
      )
    }
  }
  const requiredCapabilities = requiredCanvasCapabilities(config)
  if (requiredCapabilities.length > 0) {
    const missing = await missingCanvasCapability(assignedIds, enrolled, requiredCapabilities)
    if (missing) {
      return fail(
        'E_DEVICE_OLDER',
        `Frame ${missing.frameId} does not report the ${missing.capability} capability; update the kiosk to deploy this wall`,
        {
          frameId: missing.frameId,
          appVersion: missing.appVersion,
          requiredCapability: missing.capability,
        },
      )
    }
  }

  const canvasNames = new Map(store.layouts.map((entry) => [entry.id, entry.name]))
  for (const row of rows) {
    const other = row.data.pending ?? (isActiveOwnership(row.data.active, now) ? row.data.active : null)
    if (!other || other.canvasId === input.layoutId) continue
    for (const slot of config.slots) {
      if (slot.frameId !== row.instanceId) continue
      return fail('E_FRAME_IN_USE', 'That frame is on another scheduled or live canvas', {
        frameId: row.instanceId,
        canvasId: other.canvasId,
        canvasName: canvasNames.get(other.canvasId) ?? other.canvasId,
      })
    }
  }

  const geometry = resolveGeometry(config)
  const issues = validateGeometry(geometry)
  const blocking = issues.find((issue) => issue.code === 'E_OVERLAP' || issue.code === 'E_TOO_LARGE' || issue.code === 'E_NO_SLOTS')
  if (blocking) return fail(blocking.code, blocking.message, { slotIds: blocking.slotIds })

  const albumId = layout.settings.albumId
  const sourceAlbum: Album | undefined = albumId ? store.albums.find((entry) => entry.id === albumId && entry.theme === 'canvas') : undefined
  if (!sourceAlbum) return fail('E_NO_ALBUM', 'Choose a canvas album before going live')
  const scenes = (sourceAlbum.scenes ?? []).filter((scene) => scene.enabled)
  if (scenes.length === 0) return fail('E_NO_SCENES', 'Enable at least one scene in the canvas album')
  for (const scene of scenes) {
    const parsed = canvasSceneSchema.safeParse(scene)
    if (!parsed.success) {
      return fail('E_SCENE_INVALID', 'A scene is invalid', {
        sceneId: scene.id,
        message: parsed.error.issues[0]?.message ?? 'Invalid scene',
      })
    }
  }

  const hasCanvasState = config.slots.map((slot) => rows.some((row) => row.instanceId === slot.frameId && Boolean(row.data.active || row.data.pending || row.data.identify)))
  const chosenLead = leadMs(input.leadMs, hasCanvasState)
  const effectiveAt = now + chosenLead
  const releaseAt = input.releaseAt ?? null
  if (releaseAt !== null && releaseAt <= effectiveAt) {
    return fail('E_RELEASE_AT', 'Release time must be after the canvas goes live')
  }
  const deploymentRevision = await deploymentRevisionOf(rows, input.layoutId) + 1
  await rememberDeploymentRevision(input.layoutId, deploymentRevision)
  // Disabled scenes must not reach the frame, and the snapshot must match the
  // library hash, which hashes only enabled scenes.
  const album = {
    ...sourceAlbum,
    scenes,
    layers: sourceAlbum.layers?.map((layer) => ({ ...layer, scenes: layer.scenes.filter((scene) => scene.enabled) })).filter((layer) => layer.scenes.length > 0),
  } as CanvasAlbum
  const deploymentAlbum = deploymentAlbumFrom(album as CanvasAlbum)

  const members: DeployMember[] = []
  const updates: { instanceId: string; state: CanvasState }[] = []
  for (const slot of config.slots) {
    if (!slot.frameId) continue
    const marker = geometry.slots.find((resolved) => resolved.slotId === slot.id)?.marker ?? members.length + 1
    const deployment: CanvasDeployment = {
      canvasId: layout.id,
      name: layout.name,
      revision: deploymentRevision,
      effectiveAt,
      releaseAt,
      slotId: slot.id,
      config,
      album: deploymentAlbum,
      frameSizes: assignedSizes,
    }
    const state = promoteElapsedPending(stateForRow(rows.find((row) => row.instanceId === slot.frameId)), now)
    updates.push({ instanceId: slot.frameId, state: { ...state, pending: deployment } })
    members.push({ slotId: slot.id, frameId: slot.frameId, marker })
  }

  const present = new Set(config.slots.map((slot) => slot.frameId))
  const skipped: SkippedMember[] = []
  for (const row of rows) {
    const owner = row.data.pending ?? row.data.active
    if (!owner || owner.canvasId !== input.layoutId || present.has(row.instanceId)) continue
    if (!enrolled.has(row.instanceId) && !docs.has(row.instanceId)) {
      skipped.push({ frameId: row.instanceId, reason: 'revoked' })
      continue
    }
    const state = promoteElapsedPending(stateForRow(row), now)
    let active = state.active
    if (active && active.canvasId === input.layoutId) {
      if (active.releaseAt !== null && active.releaseAt <= now) {
        active = null
      } else {
        const endsAt = active.releaseAt === null ? effectiveAt : Math.min(active.releaseAt, effectiveAt)
        active = { ...active, releaseAt: endsAt }
      }
    }
    updates.push({
      instanceId: row.instanceId,
      state: { ...state, active, pending: null },
    })
  }

  await writeStates(updates)
  await audit(input.actor, 'canvas_deploy', 'canvas', layout.id, {
    revision: deploymentRevision,
    effectiveAt,
    members: members.map((member) => member.frameId),
  })
  return {
    ok: true,
    revision: deploymentRevision,
    effectiveAt,
    leadMs: chosenLead,
    members,
    skipped,
  }
}

export async function deployCanvas(input: Parameters<typeof deployCanvasNow>[0]): Promise<DeployResult> {
  return serialiseCanvasWrite(() => deployCanvasNow(input))
}

async function releaseCanvasNow(input: {
  layoutId: string
  leadMs?: number
  actor: string
}): Promise<ReleaseResult> {
  const loaded = await loadLayout(input.layoutId)
  if (isFailure(loaded)) return loaded
  const { layout } = loaded
  const now = Date.now()
  await pruneCanvasState(now)
  const rows = await listCanvasStates()
  const enrolled = await enrolledIds()
  const docs = await frameDocumentIds()
  const affected = rows.filter((row) =>
    row.data.active?.canvasId === layout.id || row.data.pending?.canvasId === layout.id,
  )
  const chosenLead = leadMs(input.leadMs, affected.map(() => true))
  let releaseAt = now + chosenLead
  const assignedFrames = new Set(loaded.config.slots.map((slot) => slot.frameId).filter((id): id is string => Boolean(id)))
  for (const row of affected) {
    if ((!enrolled.has(row.instanceId) && !docs.has(row.instanceId)) || !assignedFrames.has(row.instanceId)) continue
    const pendingLive = row.data.pending?.canvasId === layout.id && row.data.pending.effectiveAt <= now
      ? row.data.pending
      : null
    const owner = pendingLive ?? (row.data.active?.canvasId === layout.id ? row.data.active : null)
    if (owner && owner.releaseAt !== null && owner.releaseAt > now && owner.releaseAt < releaseAt) {
      releaseAt = owner.releaseAt
    }
  }
  const revision = await deploymentRevisionOf(rows, layout.id)
  const updates: { instanceId: string; state: CanvasState }[] = []
  const members: DeployMember[] = []
  const skipped: SkippedMember[] = []

  for (const row of affected) {
    if (!enrolled.has(row.instanceId) && !docs.has(row.instanceId)) {
      skipped.push({ frameId: row.instanceId, reason: 'revoked' })
      continue
    }
    const state = promoteElapsedPending(stateForRow(row), now)
    const ownsActive = state.active?.canvasId === layout.id
    const activeCurrent = Boolean(ownsActive && state.active)
      && (state.active!.releaseAt === null || state.active!.releaseAt > now)
    const nextActive = activeCurrent
      ? {
          ...state.active!,
          releaseAt: state.active!.releaseAt === null
            ? releaseAt
            : Math.min(state.active!.releaseAt, releaseAt),
        }
      : ownsActive ? null : state.active
    const ownsPending = state.pending?.canvasId === layout.id
    const nextPending = ownsActive || ownsPending ? null : state.pending
    updates.push({ instanceId: row.instanceId, state: { ...state, active: nextActive, pending: nextPending } })
    const slot = loaded.config.slots.find((entry) => entry.frameId === row.instanceId)
    members.push({
      slotId: slot?.id ?? state.active?.slotId ?? state.pending?.slotId ?? '',
      frameId: row.instanceId,
      marker: 0,
    })
  }

  await writeStates(updates)
  await audit(input.actor, 'canvas_release', 'canvas', layout.id, {
    revision,
    releaseAt,
    members: members.map((member) => member.frameId),
  })
  return { ok: true, revision, releaseAt, leadMs: chosenLead, members, skipped }
}

export async function releaseCanvas(input: Parameters<typeof releaseCanvasNow>[0]): Promise<ReleaseResult> {
  return serialiseCanvasWrite(() => releaseCanvasNow(input))
}

export async function identifyCanvas(input: {
  layoutId: string
  seconds: number
  actor: string
}): Promise<IdentifyResult> {
  if (!Number.isInteger(input.seconds) || input.seconds < 0 || input.seconds > 120) {
    return fail('E_IDENTIFY_SECONDS', 'Identify seconds must be 0 or between 1 and 120')
  }
  const loaded = await loadLayout(input.layoutId)
  if (isFailure(loaded)) return loaded
  const { layout, config } = loaded
  const now = Date.now()
  await pruneCanvasState(now)
  const rows = await listCanvasStates()
  const docs = await frameDocumentIds()
  const enrolled = await enrolledIds()
  const assignedIds = new Set(config.slots.map((slot) => slot.frameId).filter((id): id is string => Boolean(id)))
  const eligibility = await frameEligibility(assignedIds, now)
  const cancelling = input.seconds === 0
  const requiredCapabilities = requiredCanvasCapabilities(config)
  const needsCapability = !cancelling && requiredCapabilities.length > 0
  const caps = needsCapability ? await deviceCapabilities(assignedIds) : null
  const geometry = resolveGeometry(config)
  const until = cancelling ? null : now + input.seconds * 1000
  const updates: { instanceId: string; state: CanvasState }[] = []
  const members: DeployMember[] = []
  const skipped: SkippedMember[] = []

  for (const slot of config.slots) {
    if (!slot.frameId) {
      skipped.push({ frameId: slot.frameId, slotId: slot.id, reason: 'unassigned' })
      continue
    }
    const member = eligibility.get(slot.frameId)
    if (!docs.has(slot.frameId) && !member?.eligible) {
      skipped.push({ frameId: slot.frameId, reason: 'revoked' })
      continue
    }
    if (!member?.eligible) {
      const canCancelStale =
        cancelling && member?.reason === 'virtual-not-present' && docs.has(slot.frameId)
      if (!canCancelStale) {
        skipped.push({
          frameId: slot.frameId,
          reason: member?.reason === 'revoked' || member?.reason === 'unknown'
            ? 'revoked'
            : 'not present',
        })
        continue
      }
    }
    if (needsCapability && enrolled.has(slot.frameId)) {
      const info = caps?.get(slot.frameId)
      if (requiredCapabilities.some((capability) => !info?.capabilities.has(capability))) {
        skipped.push({ frameId: slot.frameId, slotId: slot.id, reason: 'device older' })
        continue
      }
    }
    const row = rows.find((entry) => entry.instanceId === slot.frameId)
    const state = stateForRow(row)
    const marker = geometry.slots.find((resolved) => resolved.slotId === slot.id)?.marker ?? members.length + 1
    const identify: CanvasIdentify | null = until === null ? null : {
      until,
      canvasName: layout.name,
      frameId: slot.frameId,
      label: slot.label ?? null,
      marker,
      count: config.slots.filter((entry) => entry.frameId !== null).length,
    }
    updates.push({ instanceId: slot.frameId, state: { ...state, identify } })
    members.push({ slotId: slot.id, frameId: slot.frameId, marker })
  }

  await writeStates(updates)
  await audit(input.actor, 'canvas_identify', 'canvas', layout.id, {
    seconds: input.seconds,
    members: members.map((member) => member.frameId),
  })
  return { ok: true, until, members, skipped }
}
