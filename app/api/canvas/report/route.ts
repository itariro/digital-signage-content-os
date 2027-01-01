import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { checkLimit } from '@/lib/rate-limit'
import { clientKey } from '@/lib/request-ip'
import { recordDisplayReport } from '@/lib/canvas/reporter'
import { recordCanvasReport } from '@/lib/canvas/state-store'
import { frameIdParam } from '@/lib/frames/request'
import { remoteEntityId } from '@/lib/sync/ids'
import { displayUnauthorized, verifyDisplayAccess } from '@/lib/display-auth'
import { recordDisplayPresence } from '@/lib/display-presence'

export const dynamic = 'force-dynamic'

const FRAME_ID = /^[a-zA-Z0-9_-]{1,64}$/

const reportSchema = z.object({
  appliedRevision: z.number().int().min(0).max(1_000_000_000).nullable().optional(),
  viewportW: z.number().int().min(1).max(100_000).nullable().optional(),
  viewportH: z.number().int().min(1).max(100_000).nullable().optional(),
  fpsAvg: z.number().min(0).max(240).nullable().optional(),
  clockOffsetMs: z.number().min(-60_000).max(60_000).nullable().optional(),
  clockUncertaintyMs: z.number().min(0).max(60_000).nullable().optional(),
})

export async function POST(request: NextRequest) {
  const frameId = frameIdParam(request.nextUrl) ?? 'home'
  if (!FRAME_ID.test(frameId)) return NextResponse.json({ error: 'Invalid frame id' }, { status: 400 })
  if (!(await verifyDisplayAccess(request, frameId))) return displayUnauthorized()

  // A wall commonly has many screens behind one NAT. Bucket per frame so one
  // wall's normal 10-second reports cannot exhaust another member's quota,
  // while a separate aggregate bucket still allows a full 64-screen wall.
  const caller = clientKey(request)
  const frameLimit = checkLimit(`canvas-report:frame:${frameId}:${caller}`, 60, 60_000)
  const aggregateLimit = checkLimit(`canvas-report:aggregate:${caller}`, 64 * 60, 60_000)
  if (!frameLimit.allowed || !aggregateLimit.allowed) {
    return NextResponse.json({ error: 'rate limited' }, { status: 429 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const parsed = reportSchema.safeParse(body)
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid report' }, { status: 400 })

  const entityId = remoteEntityId(frameId)
  const report = {
    appliedRevision: parsed.data.appliedRevision ?? null,
    viewportW: parsed.data.viewportW ?? null,
    viewportH: parsed.data.viewportH ?? null,
    fpsAvg: parsed.data.fpsAvg ?? null,
  }
  recordDisplayReport(entityId, report)
  await recordDisplayPresence(frameId, { userAgent: request.headers.get('user-agent') })
  try {
    await recordCanvasReport(entityId, {
      ...report,
      ...(parsed.data.clockOffsetMs !== undefined ? { clockOffsetMs: parsed.data.clockOffsetMs } : {}),
      ...(parsed.data.clockUncertaintyMs !== undefined
        ? { clockUncertaintyMs: parsed.data.clockUncertaintyMs }
        : {}),
    })
  } catch (error) {
    console.error('[canvas/report] Failed to persist report:', error)
  }
  return new NextResponse(null, { status: 204 })
}
