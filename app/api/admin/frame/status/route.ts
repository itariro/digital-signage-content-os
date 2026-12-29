import { NextResponse } from 'next/server'
import { localRequestHasAdmin, redactCommandLogs, requireLocalFrame } from '@/lib/local-frame/http'
import { buildLocalDashboard } from '@/lib/local-frame/service'

export const dynamic = 'force-dynamic'

export async function GET(request?: Request) {
  const denied = requireLocalFrame()
  if (denied) return denied
  const dashboard = await buildLocalDashboard()
  if (!(request && await localRequestHasAdmin(request.headers))) {
    dashboard.recentCommands = redactCommandLogs(dashboard.recentCommands)
  }
  return NextResponse.json(dashboard, {
    headers: { 'Cache-Control': 'no-store' },
  })
}
