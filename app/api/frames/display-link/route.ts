import { NextResponse } from 'next/server'
import { getDatabaseMode } from '@/lib/db/mode'
import { isLibraryFrame } from '@/lib/canvas/library'
import { requireHostedOperator } from '@/lib/http-auth'
import { createDisplaySetupPath } from '@/lib/display-auth'

export const dynamic = 'force-dynamic'

const FRAME_ID = /^[a-zA-Z0-9_-]{1,64}$/

export async function GET(request: Request) {
  const operator = await requireHostedOperator(request)
  if (operator && !operator.ok) {
    return NextResponse.json(
      { error: operator.reason },
      { status: operator.reason === 'misconfigured' ? 500 : 401 },
    )
  }
  const url = new URL(request.url)
  const frameId = url.searchParams.get('frame')?.trim() ?? ''
  if (!FRAME_ID.test(frameId) || isLibraryFrame(frameId)) {
    return NextResponse.json({ error: 'Invalid frame id' }, { status: 400 })
  }
  const hosted = getDatabaseMode() === 'postgres'
  const displayUrl = hosted
    ? await createDisplaySetupPath(frameId)
    : `/frame/${encodeURIComponent(frameId)}`
  if (url.searchParams.get('redirect') === '1') {
    const response = NextResponse.redirect(new URL(displayUrl, request.url), 303)
    response.headers.set('Cache-Control', 'no-store, max-age=0')
    return response
  }
  return NextResponse.json(
    { displayUrl },
    { headers: { 'Cache-Control': 'no-store, max-age=0' } },
  )
}
