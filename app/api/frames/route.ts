import { NextResponse } from 'next/server'
import { desc, eq, ne } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { getDb } from '@/lib/db'
import { getDatabaseMode } from '@/lib/db/mode'
import { getTables } from '@/lib/db/tables'
import { mutateStore, normalize, readStore } from '@/lib/store'
import type { CanvasConfig, FrameStore } from '@/lib/types'
import { requireHostedOperator } from '@/lib/http-auth'
import { CANVAS_LIBRARY_ID, isLibraryFrame } from '@/lib/canvas/library'
import { SYSTEM_CLOCK, syncedCanvasTime } from '@/lib/canvas/clock'
import { getCanvasClock } from '@/lib/canvas/clock-service'
import { listCanvasStates } from '@/lib/canvas/state-store'
import { summarizeFrameOutput } from '@/lib/frame-output'
import { getDecision } from '@/lib/engine/state'
import { getLocalEnrollmentSummary } from '@/lib/frame-enrollment'
import { remoteEntityId } from '@/lib/sync/ids'
import { displayTokenForFrame } from '@/lib/display-auth'
import { resolveStoreTimezone } from '@/lib/schedule'
import { frameHostTimezone } from '@/lib/zoned-time'
import {
  resolveCanvasPreRoll,
  resolveCanvasTakeover,
  resolvePendingCanvasDeployment,
} from '@/lib/canvas/takeover'
import { resolveGridCells } from '@/lib/canvas/geometry'
import { clearFrameKind, listFrameKinds, setFrameKind } from '@/lib/frame-identity'
import { clearDisplaySession } from '@/lib/display-auth'
import { classifyFrameDirectoryState } from '@/lib/frame-directory'

export const dynamic = 'force-dynamic'

function validId(value: unknown) {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value)
}

// A provisioned kiosk (INSTANCE_ID set) manages EXACTLY ONE frame: 'home'
// (user design resolution). Multi-frame lives on the console.
function singleFrameViolation(): NextResponse | null {
  if (!process.env.INSTANCE_ID) return null
  return NextResponse.json(
    { error: 'A provisioned instance manages only the home frame; onboard another screen as its own instance' },
    { status: 400 },
  )
}

type WallSummary = { id: string; name: string; state: 'draft' | 'scheduled' | 'live'; row: number; col: number }

function wallPosition(
  config: CanvasConfig,
  index: number,
): { row: number; col: number } {
  if (config.arrangement === 'grid') {
    const cell = resolveGridCells(config, config.slots.length)[index] ?? { row: 0, col: 0 }
    return { row: cell.row + 1, col: cell.col + 1 }
  }
  if (config.arrangement === 'column') return { row: index + 1, col: 1 }
  return { row: 1, col: index + 1 }
}

export async function GET(request?: Request) {
  if (getDatabaseMode() === 'postgres' && !request) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  const operator = await requireHostedOperator(request as Request)
  if (operator && !operator.ok) {
    return NextResponse.json({ error: operator.reason }, { status: operator.reason === 'misconfigured' ? 500 : 401 })
  }

  const frameDocuments = getTables().frameDocuments
  const [documents, canvasRows, instanceRows, libraryStore, frameKinds] = await Promise.all([
    getDb().select().from(frameDocuments)
      .where(ne(frameDocuments.identifier, CANVAS_LIBRARY_ID))
      .orderBy(desc(frameDocuments.updatedAt)),
    listCanvasStates(),
    getDb().select({
      id: getTables().instances.id,
      lastSeenAt: getTables().instances.lastSeenAt,
    }).from(getTables().instances),
    readStore(CANVAS_LIBRARY_ID),
    listFrameKinds(),
  ])
  const now = new Date()
  const clock = process.env.INSTANCE_ID ? getCanvasClock(now.getTime()) : SYSTEM_CLOCK
  const canvasNowMs = syncedCanvasTime(clock, now.getTime())
  const canvasById = new Map(canvasRows.map((row) => [row.instanceId, row]))
  const instancesById = new Map(instanceRows.map((row) => [row.id, row]))
  const documentIds = new Set(documents.map((document) => document.identifier))
  const enrollment = getLocalEnrollmentSummary()
  const hosted = getDatabaseMode() === 'postgres'
  const hostTimezone = frameHostTimezone(getDatabaseMode()) ?? null

  const canvasLayouts = new Map(
    (libraryStore?.layouts ?? [])
      .filter((layout) => layout.kind === 'canvas' && layout.canvas)
      .map((layout) => [layout.id, layout]),
  )
  const wallByFrame = new Map<string, WallSummary>()
  // Deployed snapshots decide the badge first. Draft slots are only a
  // fallback, so editing a wall cannot move a live or scheduled frame's badge.
  for (const row of canvasRows) {
    const state = row.data
    if (!state) continue
    const live = resolveCanvasTakeover(state, canvasNowMs)?.deployment ?? null
    const scheduled = live
      ? null
      : resolveCanvasPreRoll(state, canvasNowMs)?.deployment ??
        resolvePendingCanvasDeployment(state, canvasNowMs)
    const deployment = live ?? scheduled
    if (!deployment) continue
    const slots = deployment.config.slots
    const slotIndex = slots.findIndex((slot) => slot.id === deployment.slotId)
    if (slotIndex < 0) continue
    const pos = wallPosition(deployment.config, slotIndex)
    wallByFrame.set(row.instanceId, {
      id: deployment.canvasId,
      name: deployment.name,
      state: live ? 'live' : 'scheduled',
      row: pos.row,
      col: pos.col,
    })
  }
  for (const layout of canvasLayouts.values()) {
    if (!layout.canvas) continue
    layout.canvas.slots.forEach((slot, index) => {
      if (!slot.frameId || wallByFrame.has(slot.frameId)) return
      const pos = wallPosition(layout.canvas!, index)
      wallByFrame.set(slot.frameId, {
        id: layout.id,
        name: layout.name,
        state: 'draft',
        row: pos.row,
        col: pos.col,
      })
    })
  }

  const frameSummaries = await Promise.all(documents.map(async (document) => {
    const store = document.data as FrameStore
    const normalized = normalize(store)
    const layouts = Array.isArray(normalized?.layouts) ? normalized.layouts : []
    // Top-level layout fields are the configured local fallback that PATCH
    // edits through activeId. output.* is what is actually on screen.
    const fallbackLayout = layouts.find((layout) => layout.id === normalized?.activeId) ?? null
    const instance = instancesById.get(document.identifier)
    const directoryState = classifyFrameDirectoryState({
      isLocal: document.identifier === 'home' && getDatabaseMode() === 'sqlite',
      hasDocument: true,
      hasEnrollment: Boolean(instance),
      checkedIn: Boolean(instance?.lastSeenAt),
      frameKind: frameKinds.get(document.identifier) ?? null,
    })
    let decisionLayoutId: string | undefined
    try {
      const { decision } = await getDecision(document.identifier, now, {
        recordHistory: false,
        preferActiveDecision: true,
      })
      if (decision.layoutId) decisionLayoutId = decision.layoutId
    } catch (error) {
      console.error('[frames] Failed to resolve the display decision:', error)
    }
    const row = canvasById.get(remoteEntityId(document.identifier))
    const output = summarizeFrameOutput(normalized, row?.data ?? null, canvasNowMs, now.getTime(),
      decisionLayoutId ? { localLayoutId: decisionLayoutId } : undefined)
    const token = hosted && !directoryState.needsAttention ? await displayTokenForFrame(document.identifier) : null
    return {
      id: document.identifier,
      name: document.name,
      ...directoryState,
      hosted,
      layoutId: fallbackLayout?.id ?? null,
      layoutName: fallbackLayout?.name ?? null,
      layouts: layouts.map((layout) => ({ id: layout.id, name: layout.name })),
      albums: (normalized.albums ?? []).map((album) => ({ id: album.id, name: album.name, theme: album.theme })),
      schedule: normalized.schedule,
      timezone: resolveStoreTimezone(normalized, hostTimezone),
      hostTimezone,
      wall: wallByFrame.get(document.identifier) ?? null,
      resolutionWidth: document.resolutionWidth,
      resolutionHeight: document.resolutionHeight,
      screenWidthMm: document.screenWidthMm,
      screenHeightMm: document.screenHeightMm,
      updatedAt: document.updatedAt,
      output,
      ...(token ? { displayKey: token } : {}),
      ...(enrollment && document.identifier === 'home' ? { enrollment } : {}),
    }
  }))
  const missingDocuments = instanceRows
    .filter((instance) => !documentIds.has(instance.id))
    .map((instance) => ({
      id: instance.id,
      name: instance.id,
      ...classifyFrameDirectoryState({
        isLocal: false,
        hasDocument: false,
        hasEnrollment: true,
        checkedIn: Boolean(instance.lastSeenAt),
        frameKind: null,
      }),
      layoutId: null,
      layoutName: null,
      layouts: [],
      wall: wallByFrame.get(instance.id) ?? null,
      resolutionWidth: 1920,
      resolutionHeight: 1080,
      screenWidthMm: null,
      screenHeightMm: null,
    }))
  return NextResponse.json([...frameSummaries, ...missingDocuments])
}

export async function POST(request: Request) {
  const operator = await requireHostedOperator(request)
  if (operator && !operator.ok) {
    return NextResponse.json({ error: operator.reason }, { status: operator.reason === 'misconfigured' ? 500 : 401 })
  }

  const body = await request.json().catch(() => null)
  if (!body || !validId(body.id) || typeof body.name !== 'string' || !body.name.trim()) {
    return NextResponse.json({ error: 'Frame ID and name are required' }, { status: 400 })
  }
  const db = getDb()
  const frameDocuments = getTables().frameDocuments
  const now = new Date()
  const identifier = body.id.trim()
  if (isLibraryFrame(identifier)) return NextResponse.json({ error: 'That frame id is reserved' }, { status: 400 })
  const violation = singleFrameViolation()
  if (violation && identifier !== 'home') return violation
  const [existingFrames, existingInstances] = await Promise.all([
    db.select({ id: frameDocuments.id }).from(frameDocuments).where(eq(frameDocuments.identifier, identifier)).limit(1),
    db.select({ id: getTables().instances.id }).from(getTables().instances).where(eq(getTables().instances.id, identifier)).limit(1),
  ])
  if (existingFrames.length > 0) return NextResponse.json({ error: 'Frame ID already exists' }, { status: 409 })
  const homeStore = await readStore()
  if (!homeStore) return NextResponse.json({ error: 'Home frame is not available' }, { status: 503 })
  const data = structuredClone(homeStore)
  data.activeId = null
  data.schedule = { ...data.schedule, enabled: false, rules: [] }
  await db.insert(frameDocuments).values({
    id: nanoid(12), identifier, name: body.name.trim(), data,
    createdAt: now, updatedAt: now, resolutionWidth: Number(body.resolutionWidth) || 1920, resolutionHeight: Number(body.resolutionHeight) || 1080,
    screenWidthMm: Number(body.screenWidthMm) || null, screenHeightMm: Number(body.screenHeightMm) || null,
  })
  if (existingInstances.length === 0) await setFrameKind(identifier, 'virtual')
  return NextResponse.json({ ok: true, id: identifier }, { status: 201 })
}

export async function PATCH(request: Request) {
  const operator = await requireHostedOperator(request)
  if (operator && !operator.ok) {
    return NextResponse.json({ error: operator.reason }, { status: operator.reason === 'misconfigured' ? 500 : 401 })
  }

  const body = await request.json().catch(() => null)
  if (!body || !validId(body.id)) return NextResponse.json({ error: 'Valid frame ID is required' }, { status: 400 })
  if (isLibraryFrame(body.id)) return NextResponse.json({ error: 'The canvas library is not a frame' }, { status: 400 })
  const patchViolation = singleFrameViolation()
  if (patchViolation && body.id !== 'home') return patchViolation
  const db = getDb()
  const frameDocuments = getTables().frameDocuments
  const [document] = await db.select().from(frameDocuments).where(eq(frameDocuments.identifier, body.id)).limit(1)
  if (!document) return NextResponse.json({ error: 'Frame not found' }, { status: 404 })
  if (body.layoutId !== undefined && !document.data) {
    return NextResponse.json({ error: 'Frame data not found' }, { status: 404 })
  }

  // Every PATCH goes through mutateStore so the frame document revision
  // increments and sync sees the change. Metadata columns are written after.
  let layoutOverride: string | null | undefined
  if (body.layoutId !== undefined) {
    const data = document.data as FrameStore
    layoutOverride = typeof body.layoutId === 'string' && data.layouts.some((layout) => layout.id === body.layoutId)
      ? body.layoutId
      : null
  }
  const store = await mutateStore((current) => {
    if (layoutOverride !== undefined) current.activeId = layoutOverride
  }, body.id)

  const updates: Record<string, unknown> = { updatedAt: new Date() }
  if (typeof body.name === 'string' && body.name.trim()) updates.name = body.name.trim()
  for (const [key, column] of [['resolutionWidth', 'resolutionWidth'], ['resolutionHeight', 'resolutionHeight'], ['screenWidthMm', 'screenWidthMm'], ['screenHeightMm', 'screenHeightMm']] as const) {
    if (body[key] !== undefined) updates[column] = body[key] === null || body[key] === '' ? null : Math.max(1, Number(body[key]))
  }
  if (Object.keys(updates).length > 0) {
    await db.update(frameDocuments).set(updates).where(eq(frameDocuments.identifier, body.id))
  }
  return NextResponse.json({ ok: true, activeId: store.activeId })
}

export async function DELETE(request: Request) {
  const operator = await requireHostedOperator(request)
  if (operator && !operator.ok) {
    return NextResponse.json({ error: operator.reason }, { status: operator.reason === 'misconfigured' ? 500 : 401 })
  }

  const id = new URL(request.url).searchParams.get('id')
  if (!id || !validId(id) || id === 'home' || isLibraryFrame(id)) {
    return NextResponse.json({ error: 'That frame cannot be removed' }, { status: 400 })
  }
  const deleteViolation = singleFrameViolation()
  if (deleteViolation) return deleteViolation
  const frameDocuments = getTables().frameDocuments
  const result = await getDb().delete(frameDocuments).where(eq(frameDocuments.identifier, id))
  const r = result as unknown as { changes?: number; rowCount?: number }
  await clearFrameKind(id)
  await clearDisplaySession(id)
  return NextResponse.json({ ok: true, deleted: r.changes ?? r.rowCount ?? 0 })
}
