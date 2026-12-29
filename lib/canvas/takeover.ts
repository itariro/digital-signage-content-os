import type { CanvasIdentify, CanvasState, CanvasDeployment } from '@/lib/types'
import { resolveGeometry, type FrameScreenSize, type ResolvedGeometry, type ResolvedSlot } from './geometry'

export type CanvasTakeover = {
  deployment: CanvasDeployment
  geometry: ResolvedGeometry
  slot: ResolvedSlot
}

export function hasCanvasSlot(deployment: CanvasDeployment | null | undefined): deployment is CanvasDeployment {
  return !!deployment && Array.isArray(deployment.config?.slots) &&
    deployment.config.slots.some((slot) => slot?.id === deployment.slotId)
}

export function isCanvasDeploymentLive(deployment: CanvasDeployment, nowMs: number): boolean {
  return nowMs >= deployment.effectiveAt &&
    (deployment.releaseAt === null || nowMs < deployment.releaseAt)
}

export function isCanvasIdentifyLive(identify: CanvasIdentify | null | undefined, nowMs: number): identify is CanvasIdentify {
  return Boolean(identify && identify.until > nowMs)
}

function takeoverFor(deployment: CanvasDeployment, frames: FrameScreenSize[]): CanvasTakeover | null {
  if (!hasCanvasSlot(deployment)) return null
  const geometry = resolveGeometry(deployment.config, frames)
  const slot = geometry.slots.find((entry) => entry.slotId === deployment.slotId)
  return slot ? { deployment, geometry, slot } : null
}

/**
 * A canvas takeover overrides the frame's own layout and schedule while it is
 * live. It never mutates the frame document, so releasing needs no restore.
 */
export function resolveCanvasTakeover(state: CanvasState | null, nowMs: number, frames: FrameScreenSize[] = []): CanvasTakeover | null {
  if (!state) return null

  const candidate =
    state.pending && isCanvasDeploymentLive(state.pending, nowMs) ? state.pending : state.active
  if (!candidate || !isCanvasDeploymentLive(candidate, nowMs)) return null

  return takeoverFor(candidate, frames)
}

/**
 * A scheduled deployment still owns its slot before `effectiveAt`, so the
 * render model can show the pre-roll background and marker.
 */
export function resolveCanvasPreRoll(state: CanvasState | null, nowMs: number, frames: FrameScreenSize[] = []): CanvasTakeover | null {
  const deployment = state?.active
  if (!deployment || nowMs >= deployment.effectiveAt) return null
  if (deployment.releaseAt !== null && nowMs >= deployment.releaseAt) return null
  return takeoverFor(deployment, frames)
}

export function resolvePendingCanvasDeployment(state: CanvasState | null, nowMs: number): CanvasDeployment | null {
  const deployment = state?.pending
  if (!deployment || nowMs >= deployment.effectiveAt) return null
  if (deployment.releaseAt !== null && nowMs >= deployment.releaseAt) return null
  return hasCanvasSlot(deployment) ? deployment : null
}
