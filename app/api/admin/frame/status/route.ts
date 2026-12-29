import { NextResponse } from 'next/server'
import { requireLocalFrame } from '@/lib/local-frame/http'
import { buildLocalDashboard } from '@/lib/local-frame/service'

export const dynamic = 'force-dynamic'

export async function GET() {
  const denied = requireLocalFrame()
  if (denied) return denied
  return NextResponse.json(await buildLocalDashboard(), {
    headers: { 'Cache-Control': 'no-store' },
  })
}
