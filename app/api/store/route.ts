import { NextResponse, after } from 'next/server'
import { readStore } from '@/lib/store'
import { applyBobOverlay, getBobNotifications, tickBobEngine } from '@/lib/bob-bridge'
import { frameIdParam } from '@/lib/frames/request'
import { isLibraryFrame } from '@/lib/canvas/library'
import { authorizeDisplayOrOperator, displayUnauthorized } from '@/lib/display-auth'
import { isOperatorRequest } from '@/lib/operator-request'
import { recordDisplayPresence } from '@/lib/display-presence'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const frameId = frameIdParam(request.url) ?? 'home'
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(frameId)) {
    return NextResponse.json({ error: 'Invalid frame id' }, { status: 400 })
  }
  const access = await authorizeDisplayOrOperator(request, frameId)
  if (!access.ok) return displayUnauthorized()
  const store = await readStore(frameId)
  if (!store) return NextResponse.json({ error: 'Frame not found' }, { status: 404 })
  // The library is an authoring document, not a display. Driving Bob would
  // publish a notification the library can never show.
  if (!isLibraryFrame(frameId)) {
    after(async () => {
      await tickBobEngine(frameId)
    })
    if (access.display && !isOperatorRequest(request)) {
      await recordDisplayPresence(frameId, { userAgent: request.headers.get('user-agent') })
    }
  }
  return NextResponse.json(applyBobOverlay(store, getBobNotifications(frameId)), {
    headers: {
      'Cache-Control': 'no-store, max-age=0',
    },
  })
}
