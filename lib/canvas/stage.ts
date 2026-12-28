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
