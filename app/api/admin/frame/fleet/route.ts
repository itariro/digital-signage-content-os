import { NextResponse } from 'next/server'
import { requireLocalFrame } from '@/lib/local-frame/http'
import { buildLocalFleetSummary } from '@/lib/local-frame/service'

export const dynamic = 'force-dynamic'

export async function GET() {
  const denied = requireLocalFrame()
  if (denied) return denied
  return NextResponse.json(
    { frames: [await buildLocalFleetSummary()] },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
