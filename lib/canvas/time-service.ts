import { checkLimit } from '@/lib/rate-limit'

export const CANVAS_TIME_LIMIT = 600
export const CANVAS_TIME_INGRESS_LIMIT = 6_000
export const CANVAS_TIME_WINDOW_MS = 60_000

export type CanvasTimeBody = { t: number; receivedAt: number; sentAt: number }

export type CanvasTimeResponse = {
  body: CanvasTimeBody
  headers: { 'Cache-Control': string }
}

export type CanvasTimeLimit =
  | { ok: true }
  | { ok: false; retryAfterMs: number }

export type CanvasTimeResult =
  | ({ ok: true } & CanvasTimeResponse)
  | { ok: false; retryAfterMs: number }

export function allowCanvasTimeIngress(scope: string, now: () => number = Date.now): boolean {
  return checkLimit(`canvas-time-ingress:${scope}`, CANVAS_TIME_INGRESS_LIMIT, CANVAS_TIME_WINDOW_MS, now).allowed
}

export function checkCanvasTimeLimit(scope: string, now: () => number = Date.now): CanvasTimeLimit {
  const limit = checkLimit(`canvas-time:${scope}`, CANVAS_TIME_LIMIT, CANVAS_TIME_WINDOW_MS, now)
  return limit.allowed ? { ok: true } : { ok: false, retryAfterMs: limit.retryAfterMs }
}

export function canvasTimeResponse(receivedAt: number, now: () => number = Date.now): CanvasTimeResponse {
  const sentAt = now()
  return {
    body: { t: sentAt, receivedAt, sentAt },
    headers: { 'Cache-Control': 'no-store' },
  }
}

export function readCanvasTime(
  scope: string,
  receivedAt: number,
  now: () => number = Date.now,
): CanvasTimeResult {
  const limit = checkCanvasTimeLimit(scope, now)
  if (!limit.ok) return limit
  return { ok: true, ...canvasTimeResponse(receivedAt, now) }
}
