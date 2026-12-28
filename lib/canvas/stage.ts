import type { CanvasTakeover } from './takeover'

/** Largest uniform scale that fits a slot inside the viewport. */
export function fitScale(slotW: number, slotH: number, viewportW: number, viewportH: number): number {
  if (!(slotW > 0) || !(slotH > 0) || !(viewportW > 0) || !(viewportH > 0)) return 0
  return Math.min(viewportW / slotW, viewportH / slotH)
}

/**
 * Snap scene time to a shared frame grid anchored at the deployment origin so
 * every frame renders the same state for each grid slot.
 */
export function quantizeSceneTimeMs(tSinceEpochMs: number, maxFps: number): number {
  if (!Number.isFinite(tSinceEpochMs) || tSinceEpochMs < 0) return tSinceEpochMs
  const fps = Number.isFinite(maxFps) && maxFps > 0 ? maxFps : 30
  return (Math.floor((tSinceEpochMs * fps) / 1000) * 1000) / fps
}

const MAX_TIMER_DELAY_MS = 2_147_483_647

export type CanvasDeadlineOptions<T> = {
  deadline: number
  syncedNow: () => number
  setTimer: (callback: () => void, delayMs: number) => T
  clearTimer: (handle: T) => void
  onDue: () => void
}

/**
 * Arm a deadline timer that re-checks synced time before firing. If a clock
 * correction moves the synced clock backward, the timer waits the remainder
 * instead of firing early and leaving the deadline unfired.
 */
export function scheduleCanvasDeadline<T>(options: CanvasDeadlineOptions<T>): () => void {
  let handle: T | null = null
  let cancelled = false
  const schedule = (delayMs: number) => {
    const clamped = Math.min(Math.max(0, delayMs), MAX_TIMER_DELAY_MS)
    handle = options.setTimer(() => {
      if (cancelled) return
      const remaining = options.deadline - options.syncedNow()
      if (remaining > 0) {
        schedule(remaining)
        return
      }
      options.onDue()
    }, clamped)
  }
  schedule(Math.max(0, options.deadline - options.syncedNow()))
  return () => {
    cancelled = true
    if (handle !== null) options.clearTimer(handle)
  }
}

/**
 * Identifies one animation loop. React rebuilds the takeover object on every
 * render, so the loop must key on values instead of object identity. Clock
 * estimate updates must not restart the loop.
 */
export function canvasLoopKey(takeover: CanvasTakeover | null): string {
  if (!takeover) return 'none'
  const { deployment, geometry, slot } = takeover
  return [
    deployment.canvasId,
    deployment.revision,
    deployment.effectiveAt,
    deployment.releaseAt ?? 'none',
    deployment.album?.id ?? 'none',
    deployment.album?.crossfadeMs ?? 0,
    deployment.config.maxFps,
    geometry.width,
    geometry.height,
    slot.slotId,
    slot.x,
    slot.y,
    slot.w,
    slot.h,
  ].join('|')
}
