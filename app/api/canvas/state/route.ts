import { NextResponse } from 'next/server'
import { eq, inArray } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { getTables } from '@/lib/db/tables'
import { getCanvasClock, SYSTEM_CLOCK } from '@/lib/canvas/clock-service'
import { getCanvasState } from '@/lib/canvas/state-store'
import { frameIdParam } from '@/lib/frames/request'
import { frameHostTimezone } from '@/lib/zoned-time'
import { getDatabaseMode } from '@/lib/db/mode'
import { remoteEntityId } from '@/lib/sync/ids'
import { isLibraryFrame } from '@/lib/canvas/library'
import { authorizeDisplayOrOperator, displayUnauthorized } from '@/lib/display-auth'
import { isOperatorRequest } from '@/lib/operator-request'
import { recordDisplayPresence } from '@/lib/display-presence'
import type { CanvasState } from '@/lib/types'

export const dynamic = 'force-dynamic'

const FRAME_ID = /^[a-zA-Z0-9_-]{1,64}$/

/** The requesting frame plus every frame assigned to its canvas deployments. */
function memberIds(frameId: string, entityId: string, state: CanvasState | null): string[] {
  const ids = new Set<string>([frameId, entityId])
  for (const deployment of [state?.active, state?.pending]) {
    for (const slot of deployment?.config.slots ?? []) {
      if (slot.frameId) ids.add(slot.frameId)
    }
  }
  if (state?.identify?.frameId) ids.add(state.identify.frameId)
  return Array.from(ids)
}

export async function GET(request: Request) {
  const frameId = frameIdParam(request.url) ?? 'home'
  if (!FRAME_ID.test(frameId)) return NextResponse.json({ error: 'Invalid frame id' }, { status: 400 })
  const access = await authorizeDisplayOrOperator(request, frameId)
  if (!access.ok) return displayUnauthorized()

  const entityId = remoteEntityId(frameId)
  const row = await getCanvasState(entityId)
  const state = row?.data ?? null
  const ids = memberIds(frameId, entityId, state)
  const frameDocuments = getTables().frameDocuments
  const frameRows = ids.length
    ? await getDb()
        .select({
          identifier: frameDocuments.identifier,
          screenWidthMm: frameDocuments.screenWidthMm,
          screenHeightMm: frameDocuments.screenHeightMm,
        })
        .from(frameDocuments)
        .where(inArray(frameDocuments.identifier, ids))
    : []
  const frameNow = Date.now()
  const clock = process.env.INSTANCE_ID ? getCanvasClock(frameNow) : SYSTEM_CLOCK
  const timezone = frameHostTimezone(getDatabaseMode())
  const frames = frameRows.map((frame) => ({
    id: frame.identifier,
    screenWidthMm: frame.screenWidthMm ?? null,
    screenHeightMm: frame.screenHeightMm ?? null,
  }))
  const frame = frameRows.find((entry) => entry.identifier === entityId)
  if (!isLibraryFrame(frameId) && access.display && !isOperatorRequest(request)) {
    await recordDisplayPresence(frameId, { userAgent: request.headers.get('user-agent') })
  }
  return NextResponse.json(
    {
      revision: row?.revision ?? 0,
      state,
      clock,
      frameNow,
      timezone,
      frame: frame ? { id: frame.identifier, screenWidthMm: frame.screenWidthMm ?? null, screenHeightMm: frame.screenHeightMm ?? null } : null,
      frames,
    },
    { headers: { 'Cache-Control': 'no-store, max-age=0' } },
  )
}
