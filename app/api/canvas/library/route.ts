import { NextResponse } from 'next/server'
import { ne } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { getTables } from '@/lib/db/tables'
import { canvasActor } from '@/lib/canvas/http'
import { CANVAS_LIBRARY_ID, ensureCanvasLibrary } from '@/lib/canvas/library'
import { listFrameKinds } from '@/lib/frame-identity'
import { listInstanceCards } from '@/lib/console/service'
import { listCanvasStates } from '@/lib/canvas/state-store'
import {
  resolveCanvasPreRoll,
  resolveCanvasTakeover,
  resolvePendingCanvasDeployment,
} from '@/lib/canvas/takeover'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const gate = await canvasActor(request)
  if (!gate.ok) return gate.response

  const store = await ensureCanvasLibrary()
  const frameDocuments = getTables().frameDocuments
  const presenceTable = getTables().displayPresence
  const [cards, rows, documents, presenceRows, frameKinds] = await Promise.all([
    listInstanceCards(),
    listCanvasStates(),
    getDb()
      .select({
        identifier: frameDocuments.identifier,
        name: frameDocuments.name,
        screenWidthMm: frameDocuments.screenWidthMm,
        screenHeightMm: frameDocuments.screenHeightMm,
      })
      .from(frameDocuments)
      .where(ne(frameDocuments.identifier, CANVAS_LIBRARY_ID)),
    getDb().select({
      frameId: presenceTable.frameId,
      lastSeenAt: presenceTable.lastSeenAt,
    }).from(presenceTable),
    listFrameKinds(),
  ])
  const now = Date.now()
  const canvasNames = new Map(store.layouts.map((layout) => [layout.id, layout.name]))
  const presenceByFrame = new Map(
    presenceRows.map((row) => [row.frameId, new Date(row.lastSeenAt).toISOString()]),
  )
  const cardIds = new Set(cards.map((card) => card.id))

  const inCanvasFor = (frameId: string) => {
    const row = rows.find((entry) => entry.instanceId === frameId)
    if (!row?.data) return null
    const live = resolveCanvasTakeover(row.data, now)?.deployment ?? null
    const scheduled = live
      ? null
      : resolveCanvasPreRoll(row.data, now)?.deployment ??
        resolvePendingCanvasDeployment(row.data, now)
    const owner = live ?? scheduled
    if (!owner) return null
    return {
      canvasId: owner.canvasId,
      name: canvasNames.get(owner.canvasId) ?? owner.canvasId,
      state: live ? 'live' as const : 'scheduled' as const,
    }
  }

  const enrolledFrames = cards.map((card) => ({
    id: card.id,
    name: card.frame?.name ?? card.id,
    type: 'physical' as const,
    lastSeenAt: card.lastSeenAt ? new Date(card.lastSeenAt).toISOString() : null,
    screenWidthMm: card.frame?.screenWidthMm ?? null,
    screenHeightMm: card.frame?.screenHeightMm ?? null,
    inCanvas: inCanvasFor(card.id),
  }))

  const virtualFrames = documents
    .filter(
      (document) =>
        !cardIds.has(document.identifier) && frameKinds.get(document.identifier) !== 'revoked',
    )
    .map((document) => ({
      id: document.identifier,
      name: document.name,
      type: 'virtual' as const,
      lastSeenAt: presenceByFrame.get(document.identifier) ?? null,
      screenWidthMm: document.screenWidthMm ?? null,
      screenHeightMm: document.screenHeightMm ?? null,
      inCanvas: inCanvasFor(document.identifier),
    }))

  return NextResponse.json({ store, frames: [...enrolledFrames, ...virtualFrames] }, {
    headers: { 'Cache-Control': 'no-store, max-age=0' },
  })
}
