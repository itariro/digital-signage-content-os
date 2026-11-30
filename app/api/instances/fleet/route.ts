import { NextRequest, NextResponse } from 'next/server'
import { resolveActor } from '@/lib/http-auth'
import { listEnrolledFrameSummaries } from '@/lib/console/telemetry-service'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const outcome = await resolveActor(request)
  if (!outcome.ok) {
    return NextResponse.json({ error: outcome.reason }, { status: outcome.reason === 'misconfigured' ? 500 : 401 })
  }
  const frames = await listEnrolledFrameSummaries()
  return NextResponse.json({ frames })
}
