import { NextRequest, NextResponse } from 'next/server'
import { requireLocalFrame } from '@/lib/local-frame/http'
import { cancelLocalFrameCommand } from '@/lib/local-frame/commands'

export const dynamic = 'force-dynamic'

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ commandId: string }> },
) {
  const denied = requireLocalFrame()
  if (denied) return denied
  const { commandId } = await params
  const status = await cancelLocalFrameCommand(commandId)
  if (status === 'not_found') return NextResponse.json({ error: 'command not found' }, { status: 404 })
  if (status === 'not_pending') return NextResponse.json({ error: 'command is no longer cancellable' }, { status: 409 })
  return NextResponse.json({ ok: true })
}
