import { NextRequest, NextResponse } from 'next/server'
import { authenticateInstance } from '@/lib/sync/auth'
import { checkLimit } from '@/lib/rate-limit'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const receivedAt = Date.now()
  const instanceId = await authenticateInstance(request)
  if (!instanceId) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const limit = checkLimit(`canvas-time:${instanceId}`, 600, 60_000)
  if (!limit.allowed) return NextResponse.json({ error: 'rate limited' }, { status: 429 })
  const sentAt = Date.now()
  return NextResponse.json(
    { t: sentAt, receivedAt, sentAt },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
