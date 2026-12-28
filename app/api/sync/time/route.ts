import { NextRequest, NextResponse } from 'next/server'
import { authenticateInstance } from '@/lib/sync/auth'
import { readCanvasTime } from '@/lib/canvas/time-service'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const receivedAt = Date.now()
  const instanceId = await authenticateInstance(request)
  if (!instanceId) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const result = readCanvasTime(instanceId, receivedAt)
  if (!result.ok) return NextResponse.json({ error: 'rate limited' }, { status: 429 })
  return NextResponse.json(result.body, { headers: result.headers })
}
