import { NextRequest, NextResponse } from 'next/server'
import type { AdminConflict } from '@/lib/console/admin-types'
import { resolveActor } from '@/lib/http-auth'
import { discardRejectedConflicts, listConflicts } from '@/lib/sync/conflicts'
import { audit } from '@/lib/audit'

export const dynamic = 'force-dynamic'

function gateFailure(outcome: { reason: string }) {
  return NextResponse.json(
    { error: outcome.reason },
    {
      status: outcome.reason === 'misconfigured' ? 500 : 401,
      headers: { 'Cache-Control': 'no-store' },
    },
  )
}

export async function GET(request: NextRequest) {
  const outcome = await resolveActor(request)
  if (!outcome.ok) return gateFailure(outcome)

  const rows = await listConflicts()
  const conflicts: AdminConflict[] = rows
    .filter((row) => row.status === 'open' || row.status === 'rejected')
    .map(({ id, instanceId, entityType, entityId, localRevision, remoteRevision, status, createdAt }) => ({
      id,
      instanceId,
      entityType,
      entityId,
      localRevision,
      remoteRevision,
      status: status as AdminConflict['status'],
      createdAt: createdAt ? new Date(createdAt).toISOString() : null,
    }))

  return NextResponse.json({ conflicts }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: NextRequest) {
  const outcome = await resolveActor(request)
  if (!outcome.ok) return gateFailure(outcome)

  const discarded = await discardRejectedConflicts()
  await audit(outcome.actor, 'discard_rejected_conflicts', 'conflict', 'rejected', { discarded })
  return NextResponse.json({ ok: true, discarded }, { headers: { 'Cache-Control': 'no-store' } })
}
