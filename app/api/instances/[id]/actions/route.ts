import { NextRequest, NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { audit } from '@/lib/audit'
import { getDb } from '@/lib/db'
import { getTables } from '@/lib/db/tables'
import { resolveActor } from '@/lib/http-auth'
import { commandActionSchema } from '@/lib/console/telemetry-types'
import { listInstanceCommands, queueInstanceCommand } from '@/lib/console/commands-service'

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
  const commands = await listInstanceCommands(id, 30)
  return NextResponse.json({ commands }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const outcome = await resolveActor(request)
  if (!outcome.ok) {
    return NextResponse.json({ error: outcome.reason }, { status: outcome.reason === 'misconfigured' ? 500 : 401 })
  }
  const { id } = await params

  const body = await request.json().catch(() => null)
  const parsed = commandActionSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'invalid action' }, { status: 400 })
  }

  const db = getDb()
  const tables = getTables()
  const [inst] = await db.select({ id: tables.instances.id }).from(tables.instances).where(eq(tables.instances.id, id)).limit(1)
  if (!inst) return NextResponse.json({ error: 'instance not found' }, { status: 404 })

  const command = await queueInstanceCommand(id, parsed.data.action, outcome.actor, parsed.data.payload)
  await audit(outcome.actor, `instance_action:${parsed.data.action}`, 'instance', id, {
    commandId: command.id,
    payload: parsed.data.payload ?? null,
  })
  return NextResponse.json({ command }, { status: 202 })
}
