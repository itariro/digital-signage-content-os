import { NextResponse } from 'next/server'
import { mutateStore } from '@/lib/store'
import { scheduleSchema } from '@/lib/schema'
import { frameIdParam } from '@/lib/frames/request'
import { requireHostedOperator } from '@/lib/http-auth'
import { scheduleVersionError } from '@/lib/schedule-capability'

export async function PUT(request: Request) {
  const operator = await requireHostedOperator(request)
  if (operator && !operator.ok) {
    return NextResponse.json({ error: operator.reason }, { status: operator.reason === 'misconfigured' ? 500 : 401 })
  }

  const frameId = frameIdParam(request.url)
  const parsed = scheduleSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid schedule' }, { status: 400 })
  }
  const versionError = await scheduleVersionError(frameId, parsed.data)
  if (versionError) return NextResponse.json({ error: versionError }, { status: 409 })
  const store = await mutateStore((s) => {
    s.schedule = parsed.data
  }, frameId)
  return NextResponse.json({ store })
}
