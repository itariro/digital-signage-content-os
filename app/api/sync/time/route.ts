import { NextRequest, NextResponse } from 'next/server'
import { authenticateInstance, hashToken } from '@/lib/sync/auth'
import { clientKey } from '@/lib/request-ip'
import {
  allowCanvasTimeIngress,
  canvasTimeResponse,
  checkCanvasTimeLimit,
} from '@/lib/canvas/time-service'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const receivedAt = Date.now()
  if (!allowCanvasTimeIngress(clientKey(request))) {
    return NextResponse.json({ error: 'rate limited' }, { status: 429 })
  }
  const auth = request.headers.get('authorization') || ''
  const match = auth.match(/^Bearer\s+(.+)$/i)
  if (!match) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const token = match[1].trim()
  const limit = checkCanvasTimeLimit(hashToken(token))
  if (!limit.ok) return NextResponse.json({ error: 'rate limited' }, { status: 429 })
  const instanceId = await authenticateInstance(request)
  if (!instanceId) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const response = canvasTimeResponse(receivedAt)
  return NextResponse.json(response.body, { headers: response.headers })
}
