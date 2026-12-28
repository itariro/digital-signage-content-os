import { NextRequest, NextResponse } from 'next/server'
import { clientKey } from '@/lib/request-ip'
import { readCanvasTime } from '@/lib/canvas/time-service'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const receivedAt = Date.now()
  const result = readCanvasTime(clientKey(request), receivedAt)
  if (!result.ok) return NextResponse.json({ error: 'rate limited' }, { status: 429 })
  return NextResponse.json(result.body, { headers: result.headers })
}
