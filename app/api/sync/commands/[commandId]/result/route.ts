import { NextRequest, NextResponse } from 'next/server'
import { authenticateInstance } from '@/lib/sync/auth'
import { commandResultSchema } from '@/lib/console/telemetry-types'
import { recordCommandResult } from '@/lib/console/commands-service'

export const dynamic = 'force-dynamic'

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ commandId: string }> },
) {
  const instanceId = await authenticateInstance(request)
  if (!instanceId) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })

  const { commandId } = await params
  const body = await request.json().catch(() => null)
  const parsed = commandResultSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'invalid result' }, { status: 400 })
  }

  const outcome = await recordCommandResult(
    instanceId,
    commandId,
    parsed.data.status,
    parsed.data.result,
    parsed.data.error,
  )
  if (outcome === 'not_found') return NextResponse.json({ error: 'command not found' }, { status: 404 })
  if (outcome === 'conflict') return NextResponse.json({ error: 'command already recorded or not running' }, { status: 409 })
  return NextResponse.json({ ok: true })
}
