import { NextRequest, NextResponse } from 'next/server'
import { requireLocalFrameAdmin } from '@/lib/local-frame/http'
import { cancelLocalFrameCommand } from '@/lib/local-frame/commands'

export const dynamic = 'force-dynamic'

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ commandId: string }> },
) {
  const denied = await requireLocalFrameAdmin(request)
  if (denied) return denied
  const { commandId } = await params
  const status = await cancelLocalFrameCommand(commandId)
  if (status === 'not_found') return NextResponse.json({ error: 'command not found' }, { status: 404 })
  if (status === 'not_pending') return NextResponse.json({ error: 'command is no longer cancellable' }, { status: 409 })
  return NextResponse.json({ ok: true })
}
