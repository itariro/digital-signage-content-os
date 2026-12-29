import { and, eq } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { getTables } from '@/lib/db/tables'
import {
  cancelInstanceCommand,
  createInstanceCommand,
  recordCommandResult,
} from '@/lib/console/commands-service'
import type { InstanceAction, InstanceCommandRecord } from '@/lib/console/telemetry-types'
import { executeRemoteCommand } from '@/lib/kiosk/remote-commands'
import { localFrameId } from './id'

export async function queueLocalFrameCommand(
  action: InstanceAction,
  payload?: Record<string, unknown> | null,
  createdBy = 'local-admin',
): Promise<InstanceCommandRecord> {
  return createInstanceCommand({
    instanceId: localFrameId(),
    action,
    payload: payload ?? null,
    createdBy,
  })
}

async function claimLocalCommand(id: string): Promise<boolean> {
  const c = getTables().instanceCommands
  const now = new Date()
  const updated = await getDb().update(c)
    .set({ status: 'running', dispatchedAt: now, deliveredAt: now })
    .where(and(
      eq(c.id, id),
      eq(c.instanceId, localFrameId()),
      eq(c.status, 'pending'),
    ))
    .returning({ id: c.id })
  return updated.length > 0
}

export async function executeLocalFrameCommand(
  id: string,
  action: InstanceAction,
  payload?: Record<string, unknown> | null,
): Promise<void> {
  if (!(await claimLocalCommand(id))) return
  try {
    const outcome = await executeRemoteCommand({ id, action, payload: payload ?? null })
    await recordCommandResult(
      localFrameId(),
      id,
      outcome.ok ? 'completed' : 'failed',
      outcome,
      outcome.ok ? undefined : outcome.summary,
    )
  } catch (error) {
    await recordCommandResult(
      localFrameId(),
      id,
      'failed',
      undefined,
      error instanceof Error ? error.message : String(error),
    )
  }
}

export async function cancelLocalFrameCommand(commandId: string) {
  return cancelInstanceCommand(localFrameId(), commandId)
}
