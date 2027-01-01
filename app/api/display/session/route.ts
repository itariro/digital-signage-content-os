import { NextResponse, type NextRequest } from 'next/server'
import { isLibraryFrame } from '@/lib/canvas/library'
import {
  consumeDisplaySetupToken,
  displaySessionCookieName,
  issueDisplaySession,
} from '@/lib/display-auth'

export const dynamic = 'force-dynamic'

const FRAME_ID = /^[a-zA-Z0-9_-]{1,64}$/

export async function GET(request: NextRequest) {
  const frameId = request.nextUrl.searchParams.get('frame')?.trim() ?? ''
  const setup = request.nextUrl.searchParams.get('setup')
  if (!FRAME_ID.test(frameId) || isLibraryFrame(frameId)) {
    return NextResponse.json({ error: 'Invalid frame id' }, { status: 400 })
  }
  const valid = await consumeDisplaySetupToken(frameId, setup)
  if (!valid) {
    return NextResponse.json({ error: 'Setup link is invalid, expired, or already used' }, { status: 401 })
  }
  const { token, maxAgeSeconds } = await issueDisplaySession(frameId)
  const response = NextResponse.redirect(
    new URL(`/frame/${encodeURIComponent(frameId)}`, request.nextUrl.origin),
    303,
  )
  response.cookies.set(displaySessionCookieName(frameId), token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: maxAgeSeconds,
  })
  response.headers.set('Cache-Control', 'no-store')
  return response
}
