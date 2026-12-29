import { clockParts, resolveDisplay } from '@/lib/schedule'
import type { Album, CanvasDeployment, CanvasState, FrameStore, Layout } from '@/lib/types'

export type FrameOutputMode = 'local' | 'scheduled' | 'canvas' | 'identify'

export type FrameOutputSummary = {
  mode: FrameOutputMode
  layoutId: string | null
  layoutName: string | null
  albumName: string | null
  canvasId: string | null
  canvasName: string | null
  canvasRevision: number | null
  slotId: string | null
  marker: number | null
  count: number | null
  effectiveAt: number | null
  releaseAt: number | null
  identifyUntil: number | null
}

export type LocalFrameEnrollmentSummary = {
  instanceId: string
  endpointOrigin: string | null
  paired: boolean
  syncEnabled: boolean
  lastSyncAt: string | null
  lastError: string | null
  running: boolean
}

export type FrameOutputStore = Pick<FrameStore, 'activeId' | 'layouts' | 'albums' | 'schedule'>

function localSelection(store: FrameOutputStore, nowMs: number): { layout: Layout | null; album: Album | null } {
  const layouts = store.layouts ?? []
  const resolved = resolveDisplay({ ...store, layouts }, clockParts(new Date(nowMs)))
  const layout = resolved.layout ?? null
  const album = layout?.settings.albumId
    ? (store.albums ?? []).find((entry) => entry.id === layout.settings.albumId) ?? null
    : null
  return { layout, album }
}

function baseSummary(mode: FrameOutputMode, layout: Layout | null, albumName: string | null): FrameOutputSummary {
  return {
    mode,
    layoutId: layout?.id ?? null,
    layoutName: layout?.name ?? null,
    albumName,
    canvasId: null,
    canvasName: null,
    canvasRevision: null,
    slotId: null,
    marker: null,
    count: null,
    effectiveAt: null,
    releaseAt: null,
    identifyUntil: null,
  }
}

function hasSlot(deployment: CanvasDeployment | null | undefined): deployment is CanvasDeployment {
  return !!deployment && deployment.config.slots.some((slot) => slot.id === deployment.slotId)
}

function deploymentSummary(
  deployment: CanvasState['active'],
  layout: Layout | null,
  mode: FrameOutputMode,
): FrameOutputSummary {
  if (!deployment) return baseSummary(mode, layout, null)
  const slotIndex = deployment.config.slots.findIndex((slot) => slot.id === deployment.slotId)
  return {
    ...baseSummary(mode, layout, deployment.album?.name ?? null),
    canvasId: deployment.canvasId,
    canvasName: deployment.name,
    canvasRevision: deployment.revision,
    slotId: deployment.slotId,
    marker: slotIndex >= 0 ? slotIndex + 1 : null,
    count: deployment.config.slots.length,
    effectiveAt: deployment.effectiveAt,
    releaseAt: deployment.releaseAt,
  }
}

export function summarizeFrameOutput(
  store: FrameOutputStore,
  canvas: CanvasState | null | undefined,
  nowMs = Date.now(),
): FrameOutputSummary {
  const { layout, album } = localSelection(store, nowMs)
  if (!canvas) return baseSummary('local', layout, album?.name ?? null)

  const liveCandidate = canvas.pending && nowMs >= canvas.pending.effectiveAt ? canvas.pending : canvas.active
  const live = hasSlot(liveCandidate) &&
    nowMs >= liveCandidate.effectiveAt &&
    (liveCandidate.releaseAt === null || nowMs < liveCandidate.releaseAt)
    ? liveCandidate
    : null
  const preRoll = hasSlot(canvas.active) &&
    nowMs < canvas.active.effectiveAt &&
    (canvas.active.releaseAt === null || nowMs < canvas.active.releaseAt)
    ? canvas.active
    : null
  const scheduled = preRoll ?? (hasSlot(canvas.pending) && nowMs < canvas.pending.effectiveAt ? canvas.pending : null)
  const activeIdentify = canvas.identify && canvas.identify.until > nowMs ? canvas.identify : null

  if (activeIdentify) {
    const deployment = live ?? preRoll ?? scheduled ?? null
    const identifySummary = deployment
      ? deploymentSummary(deployment, layout, 'identify')
      : baseSummary('identify', layout, null)
    return {
      ...identifySummary,
      mode: 'identify',
      canvasId: deployment?.canvasId ?? null,
      canvasName: activeIdentify.canvasName,
      canvasRevision: deployment?.revision ?? null,
      slotId: deployment?.slotId ?? null,
      marker: activeIdentify.marker,
      count: activeIdentify.count,
      identifyUntil: activeIdentify.until,
    }
  }

  if (live) return deploymentSummary(live, layout, 'canvas')
  if (scheduled) return deploymentSummary(scheduled, layout, 'scheduled')
  return baseSummary('local', layout, album?.name ?? null)
}
