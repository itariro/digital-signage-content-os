import { clockParts, DEFAULT_SCHEDULE, resolveDisplay, resolveStoreTimezone } from '@/lib/schedule'
import { frameHostTimezone } from '@/lib/zoned-time'
import { getDatabaseMode } from '@/lib/db/mode'
import type { Album, CanvasDeployment, CanvasState, FrameSchedule, FrameStore, Layout, ScheduleRule } from '@/lib/types'
import { sanitizeCanvasState } from '@/lib/canvas/state-validation'
import type { CanvasRenderModel } from '@/lib/canvas/render-model'
import {
  isCanvasDeploymentLive,
  isCanvasIdentifyLive,
  resolveCanvasPreRoll,
  resolveCanvasTakeover,
  resolvePendingCanvasDeployment,
} from '@/lib/canvas/takeover'
import { resolveTimezone } from '@/lib/zoned-time'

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
  preRoll: boolean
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
  & Partial<Pick<FrameStore, 'experiences'>>

function normalizeSchedule(value: unknown): FrameSchedule {
  if (!value || typeof value !== 'object') return DEFAULT_SCHEDULE
  const schedule = value as Partial<FrameSchedule>
  const rules = Array.isArray(schedule.rules)
    ? schedule.rules.filter((rule): rule is ScheduleRule =>
        !!rule && typeof rule === 'object' && typeof rule.start === 'string' && typeof rule.end === 'string')
    : []
  const night = schedule.night && typeof schedule.night === 'object'
    ? { ...DEFAULT_SCHEDULE.night, ...schedule.night }
    : DEFAULT_SCHEDULE.night
  return {
    enabled: schedule.enabled === true,
    rules,
    night,
    ...(typeof schedule.timezone === 'string' && schedule.timezone.trim() ? { timezone: schedule.timezone.trim() } : {}),
  }
}

function albumFor(layout: Layout | null, albums: Album[]): Album | null {
  return layout?.settings?.albumId
    ? albums.find((entry) => entry.id === layout.settings.albumId) ?? null
    : null
}

function localSelection(
  store: FrameOutputStore,
  nowMs: number,
  localLayoutId?: string | null,
): { layout: Layout | null; album: Album | null } {
  const raw = store as Partial<FrameOutputStore> | null | undefined
  const layouts = Array.isArray(raw?.layouts) ? raw.layouts : []
  const albums = Array.isArray(raw?.albums) ? raw.albums : []
  if (localLayoutId) {
    const selected = layouts.find((layout) => layout.id === localLayoutId)
    if (selected) return { layout: selected, album: albumFor(selected, albums) }
  }
  const timezone = resolveStoreTimezone(
    { schedule: raw?.schedule, experiences: raw?.experiences },
    frameHostTimezone(getDatabaseMode()),
  )
  const resolved = resolveDisplay(
    { activeId: raw?.activeId ?? null, layouts, schedule: normalizeSchedule(raw?.schedule) },
    clockParts(new Date(nowMs), timezone),
  )
  const layout = resolved.layout ?? null
  return { layout, album: albumFor(layout, albums) }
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
    preRoll: false,
  }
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

export type FrameOutputOptions = {
  /** Local layout chosen by the live display decision, when available. */
  localLayoutId?: string | null
}

export function summarizeFrameOutput(
  store: FrameOutputStore,
  canvasData: CanvasState | null | undefined,
  nowMs = Date.now(),
  localNowMs = nowMs,
  options?: FrameOutputOptions,
): FrameOutputSummary {
  const canvas = sanitizeCanvasState(canvasData)
  const { layout, album } = localSelection(store, localNowMs, options?.localLayoutId)
  if (!canvas) return baseSummary('local', layout, album?.name ?? null)

  const live = resolveCanvasTakeover(canvas, nowMs)?.deployment ?? null
  const preRoll = resolveCanvasPreRoll(canvas, nowMs)?.deployment ?? null
  const scheduled = preRoll ?? resolvePendingCanvasDeployment(canvas, nowMs)
  const activeIdentify = isCanvasIdentifyLive(canvas.identify, nowMs) ? canvas.identify : null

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
  if (scheduled) return { ...deploymentSummary(scheduled, layout, 'scheduled'), preRoll: Boolean(preRoll) }
  return baseSummary('local', layout, album?.name ?? null)
}

/**
 * Canvas output that is live on the display right now according to the canvas
 * render model, independent of the slower directory poll. Returns null before
 * a deployment's effective time (pre-roll) and for expired identify requests.
 */
export function liveCanvasOutput(
  directoryOutput: FrameOutputSummary,
  model: CanvasRenderModel | null | undefined,
  canvasNowMs: number,
): FrameOutputSummary | null {
  if (!model) return null
  const deployment = model.takeover?.deployment ?? null
  const liveTakeover = deployment && isCanvasDeploymentLive(deployment, canvasNowMs) ? deployment : null
  const identify = isCanvasIdentifyLive(model.identify, canvasNowMs) ? model.identify : null

  // A deployment without an album must not inherit a stale local/previous
  // album name from the slower directory response.
  const modelAlbumName = model.takeover?.deployment.album?.name ?? null
  if (identify) {
    return {
      ...directoryOutput,
      mode: 'identify',
      albumName: modelAlbumName,
      canvasId: liveTakeover?.canvasId ?? directoryOutput.canvasId ?? null,
      canvasName: identify.canvasName ?? liveTakeover?.name ?? directoryOutput.canvasName ?? null,
      canvasRevision: liveTakeover?.revision ?? directoryOutput.canvasRevision ?? null,
      slotId: liveTakeover?.slotId ?? directoryOutput.slotId ?? null,
      marker: identify.marker,
      count: identify.count ?? directoryOutput.count ?? null,
      identifyUntil: identify.until,
    }
  }
  if (!liveTakeover) return null

  const slots = Array.isArray(liveTakeover.config?.slots) ? liveTakeover.config.slots : []
  const slotIndex = slots.findIndex((slot) => slot?.id === liveTakeover.slotId)
  return {
    ...directoryOutput,
    mode: 'canvas',
    albumName: liveTakeover.album?.name ?? null,
    canvasId: liveTakeover.canvasId ?? directoryOutput.canvasId ?? null,
    canvasName: liveTakeover.name ?? directoryOutput.canvasName ?? null,
    canvasRevision: liveTakeover.revision ?? directoryOutput.canvasRevision ?? null,
    slotId: liveTakeover.slotId ?? directoryOutput.slotId ?? null,
    marker: slotIndex >= 0 ? slotIndex + 1 : directoryOutput.marker,
    count: slots.length > 0 ? slots.length : directoryOutput.count,
    effectiveAt: liveTakeover.effectiveAt ?? directoryOutput.effectiveAt ?? null,
    releaseAt: liveTakeover.releaseAt ?? directoryOutput.releaseAt ?? null,
    preRoll: false,
  }
}
