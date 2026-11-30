import { NextRequest, NextResponse } from 'next/server'
import { resolveActor } from '@/lib/http-auth'
import { getInstanceDashboard } from '@/lib/console/telemetry-service'

export const dynamic = 'force-dynamic'

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const outcome = await resolveActor(request)
  if (!outcome.ok) {
    return NextResponse.json({ error: outcome.reason }, { status: outcome.reason === 'misconfigured' ? 500 : 401 })
  }
  const { id } = await params
  const dashboard = await getInstanceDashboard(id)
  if (!dashboard) return NextResponse.json({ error: 'instance not found' }, { status: 404 })
  return NextResponse.json(dashboard, { headers: { 'Cache-Control': 'no-store' } })
}
