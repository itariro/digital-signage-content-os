import { NextRequest, NextResponse } from 'next/server'
import { audit } from '@/lib/audit'
import { resolveActor } from '@/lib/http-auth'
import { cancelInstanceCommand } from '@/lib/console/commands-service'

export const dynamic = 'force-dynamic'

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; commandId: string }> },
) {
  const outcome = await resolveActor(request)
  if (!outcome.ok) {
    return NextResponse.json({ error: outcome.reason }, { status: outcome.reason === 'misconfigured' ? 500 : 401 })
  }
  const { id, commandId } = await params
  const status = await cancelInstanceCommand(id, commandId)
  if (status === 'not_found') return NextResponse.json({ error: 'command not found' }, { status: 404 })
  if (status === 'not_pending') return NextResponse.json({ error: 'command is no longer cancellable' }, { status: 409 })

  await audit(outcome.actor, 'cancel_instance_action', 'instance', id, { commandId })
  return NextResponse.json({ ok: true })
}
