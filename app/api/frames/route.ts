import { NextResponse } from 'next/server'
import { desc, eq, ne } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { getDb } from '@/lib/db'
import { getTables } from '@/lib/db/tables'
import { readStore } from '@/lib/store'
import type { FrameStore } from '@/lib/types'
import { requireHostedOperator } from '@/lib/http-auth'
import { CANVAS_LIBRARY_ID, isLibraryFrame } from '@/lib/canvas/library'
import { SYSTEM_CLOCK, syncedCanvasTime } from '@/lib/canvas/clock'
import { getCanvasClock } from '@/lib/canvas/clock-service'
import { listCanvasStates } from '@/lib/canvas/state-store'
import { summarizeFrameOutput } from '@/lib/frame-output'
import { getDecision } from '@/lib/engine/state'
import { getLocalEnrollmentSummary } from '@/lib/frame-enrollment'
import { remoteEntityId } from '@/lib/sync/ids'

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

export async function GET() {
  const frameDocuments = getTables().frameDocuments
  const [documents, canvasRows] = await Promise.all([
    getDb().select().from(frameDocuments)
      .where(ne(frameDocuments.identifier, CANVAS_LIBRARY_ID))
      .orderBy(desc(frameDocuments.updatedAt)),
    listCanvasStates(),
  ])
  const now = new Date()
  const clock = process.env.INSTANCE_ID ? getCanvasClock(now.getTime()) : SYSTEM_CLOCK
  const canvasNowMs = syncedCanvasTime(clock, now.getTime())
  const canvasById = new Map(canvasRows.map((row) => [row.instanceId, row]))
  const enrollment = getLocalEnrollmentSummary()
  return NextResponse.json(await Promise.all(documents.map(async (document) => {
    const store = document.data as FrameStore
    const layouts = Array.isArray(store?.layouts) ? store.layouts : []
    // Top-level layout fields are the configured local fallback that PATCH
    // edits through activeId. output.* is what is actually on screen.
    const fallbackLayout = layouts.find((layout) => layout.id === store?.activeId) ?? null
    let decisionLayoutId: string | undefined
    if (store?.experiences?.enabled === true && Array.isArray(store.experiences.rules) && store.experiences.rules.length > 0) {
      try {
        const { decision } = await getDecision(document.identifier, now, { recordHistory: false })
        if (decision.layoutId) decisionLayoutId = decision.layoutId
      } catch (error) {
        console.error('[frames] Failed to resolve the display decision:', error)
      }
    }
    const row = canvasById.get(remoteEntityId(document.identifier))
    const output = summarizeFrameOutput(store, row?.data ?? null, canvasNowMs, now.getTime(),
      decisionLayoutId ? { localLayoutId: decisionLayoutId } : undefined)
    return {
      id: document.identifier,
      name: document.name,
      layoutId: fallbackLayout?.id ?? null,
      layoutName: fallbackLayout?.name ?? null,
      layouts: layouts.map((layout) => ({ id: layout.id, name: layout.name })),
      resolutionWidth: document.resolutionWidth,
      resolutionHeight: document.resolutionHeight,
      screenWidthMm: document.screenWidthMm,
      screenHeightMm: document.screenHeightMm,
      updatedAt: document.updatedAt,
      output,
      ...(enrollment && document.identifier === 'home' ? { enrollment } : {}),
    }
  })))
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
  const [existing] = await db.select({ id: frameDocuments.id }).from(frameDocuments).where(eq(frameDocuments.identifier, identifier)).limit(1)
  if (existing) return NextResponse.json({ error: 'Frame ID already exists' }, { status: 409 })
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
  const updates: Record<string, unknown> = { updatedAt: new Date() }
  if (typeof body.name === 'string' && body.name.trim()) updates.name = body.name.trim()
  for (const [key, column] of [['resolutionWidth', 'resolutionWidth'], ['resolutionHeight', 'resolutionHeight'], ['screenWidthMm', 'screenWidthMm'], ['screenHeightMm', 'screenHeightMm']] as const) {
    if (body[key] !== undefined) updates[column] = body[key] === null || body[key] === '' ? null : Math.max(1, Number(body[key]))
  }
  if (body.layoutId !== undefined) {
    if (!document.data) return NextResponse.json({ error: 'Frame data not found' }, { status: 404 })
    const data = structuredClone(document.data as FrameStore)
    data.activeId = typeof body.layoutId === 'string' && data.layouts.some((layout) => layout.id === body.layoutId) ? body.layoutId : null
    updates.data = data
  }
  await db.update(frameDocuments).set(updates).where(eq(frameDocuments.identifier, body.id))
  return NextResponse.json({ ok: true })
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
  return NextResponse.json({ ok: true, deleted: r.changes ?? r.rowCount ?? 0 })
}
