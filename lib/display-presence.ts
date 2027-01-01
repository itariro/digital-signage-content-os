import { eq } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { getTables } from '@/lib/db/tables'

/** A display that polled within this window counts as present for deployment. */
export const DISPLAY_PRESENCE_FRESH_MS = 60_000
const WRITE_THROTTLE_MS = 5_000

export type DisplayPresence = {
  frameId: string
  firstSeenAt: Date
  lastSeenAt: Date
  userAgent: string | null
}

function toDate(value: unknown): Date | null {
  if (value instanceof Date) return value
  if (typeof value === 'number') return new Date(value)
  if (typeof value === 'string') {
    const parsed = Date.parse(value)
    return Number.isFinite(parsed) ? new Date(parsed) : null
  }
  return null
}

function toPresence(row: Record<string, unknown>): DisplayPresence {
  return {
    frameId: row.frameId as string,
    firstSeenAt: toDate(row.firstSeenAt) ?? new Date(0),
    lastSeenAt: toDate(row.lastSeenAt) ?? new Date(0),
    userAgent: (row.userAgent as string | null) ?? null,
  }
}

export async function getDisplayPresence(frameId: string): Promise<DisplayPresence | null> {
  const db = getDb()
  const table = getTables().displayPresence
  const rows = await db.select().from(table).where(eq(table.frameId, frameId)).limit(1)
  return rows[0] ? toPresence(rows[0] as Record<string, unknown>) : null
}

/**
 * Record that a screen opened or polled a frame URL. Durable in both dialects
 * so virtual-frame deployment does not depend on process memory.
 */
export async function recordDisplayPresence(
  frameId: string,
  options: { nowMs?: number; userAgent?: string | null } = {},
): Promise<void> {
  const now = options.nowMs ?? Date.now()
  const db = getDb()
  const table = getTables().displayPresence
  const existing = await getDisplayPresence(frameId)
  if (existing && now - existing.lastSeenAt.getTime() < WRITE_THROTTLE_MS) {
    return
  }
  const userAgent = options.userAgent ?? existing?.userAgent ?? null
  await db
    .insert(table)
    .values({
      frameId,
      firstSeenAt: new Date(now),
      lastSeenAt: new Date(now),
      userAgent,
    })
    .onConflictDoUpdate({
      target: table.frameId,
      set: { lastSeenAt: new Date(now), userAgent },
    })
}

export async function isDisplayPresent(
  frameId: string,
  nowMs = Date.now(),
  maxAgeMs = DISPLAY_PRESENCE_FRESH_MS,
): Promise<boolean> {
  const presence = await getDisplayPresence(frameId)
  return Boolean(presence && nowMs - presence.lastSeenAt.getTime() <= maxAgeMs)
}
