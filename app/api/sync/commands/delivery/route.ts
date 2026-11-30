import { NextRequest, NextResponse } from 'next/server'
import { authenticateInstance } from '@/lib/sync/auth'
import { commandDeliverySchema } from '@/lib/console/telemetry-types'
import { acknowledgeCommandDelivery } from '@/lib/console/commands-service'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const instanceId = await authenticateInstance(request)
  if (!instanceId) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })

  const body = await request.json().catch(() => null)
  const parsed = commandDeliverySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'invalid delivery' }, { status: 400 })
  }

  const accepted = await acknowledgeCommandDelivery(instanceId, parsed.data.commands)
  return NextResponse.json({ ok: true, accepted })
}
