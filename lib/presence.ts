/** A display that polled within this window counts as present for deployment. */
export const DISPLAY_PRESENCE_FRESH_MS = 60_000

export function isPresenceFresh(
  lastSeenAt: string | Date | null | undefined,
  nowMs = Date.now(),
  maxAgeMs = DISPLAY_PRESENCE_FRESH_MS,
): boolean {
  if (!lastSeenAt) return false
  const seenMs = lastSeenAt instanceof Date ? lastSeenAt.getTime() : Date.parse(lastSeenAt)
  if (!Number.isFinite(seenMs)) return false
  return nowMs - seenMs <= maxAgeMs
}
