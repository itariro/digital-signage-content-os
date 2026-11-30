import { NextRequest, NextResponse } from 'next/server'
import { authenticateInstance } from '@/lib/sync/auth'
import { telemetryPayloadSchema } from '@/lib/console/telemetry-types'
import { upsertInstanceTelemetry } from '@/lib/console/telemetry-service'
import { claimPendingCommands, recoverStaleCommands } from '@/lib/console/commands-service'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const instanceId = await authenticateInstance(request)
  if (!instanceId) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })

  const body = await request.json().catch(() => null)
  const parsed = telemetryPayloadSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'invalid telemetry' }, { status: 400 })
  }

  await upsertInstanceTelemetry(instanceId, parsed.data)
  await recoverStaleCommands(instanceId)
  const pendingCommands = await claimPendingCommands(instanceId)
  return NextResponse.json({ ok: true, pendingCommands })
}
