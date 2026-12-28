import { checkLimit } from '@/lib/rate-limit'

export const CANVAS_TIME_LIMIT = 600
export const CANVAS_TIME_WINDOW_MS = 60_000

export type CanvasTimeBody = { t: number; receivedAt: number; sentAt: number }

export type CanvasTimeResult =
  | { ok: true; body: CanvasTimeBody; headers: { 'Cache-Control': string } }
  | { ok: false; retryAfterMs: number }

export function readCanvasTime(
  scope: string,
  receivedAt: number,
  now: () => number = Date.now,
): CanvasTimeResult {
  const limit = checkLimit(`canvas-time:${scope}`, CANVAS_TIME_LIMIT, CANVAS_TIME_WINDOW_MS, now)
  if (!limit.allowed) return { ok: false, retryAfterMs: limit.retryAfterMs }
  const sentAt = now()
  return {
    ok: true,
    body: { t: sentAt, receivedAt, sentAt },
    headers: { 'Cache-Control': 'no-store' },
  }
}
