import { NextRequest, NextResponse } from 'next/server'
import { listInstanceCommands } from '@/lib/console/commands-service'
import { commandActionSchema } from '@/lib/console/telemetry-types'
import {
  localRequestHasAdmin,
  redactCommandLogs,
  requireLocalFrame,
  requireLocalFrameAdmin,
} from '@/lib/local-frame/http'
import { localFrameId } from '@/lib/local-frame/id'
import { executeLocalFrameCommand, queueLocalFrameCommand } from '@/lib/local-frame/commands'

export const dynamic = 'force-dynamic'

export async function GET(request?: Request) {
  const denied = requireLocalFrame()
  if (denied) return denied
  const commands = await listInstanceCommands(localFrameId(), 30)
  const visible = request && await localRequestHasAdmin(request.headers)
    ? commands
    : redactCommandLogs(commands)
  return NextResponse.json({ commands: visible }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: NextRequest) {
  const denied = await requireLocalFrameAdmin(request)
  if (denied) return denied
  const parsed = commandActionSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'invalid action' },
      { status: 400 },
    )
  }
  const command = await queueLocalFrameCommand(parsed.data.action, parsed.data.payload ?? null)
  void executeLocalFrameCommand(command.id, parsed.data.action, parsed.data.payload ?? null)
    .catch((error) => console.error('local frame command failed:', error))
  return NextResponse.json({ command }, { status: 202 })
}
