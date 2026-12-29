import { clockParts, DEFAULT_SCHEDULE, resolveDisplay } from '@/lib/schedule'
import type { Album, CanvasDeployment, CanvasState, Experiences, FrameSchedule, FrameStore, Layout, ScheduleRule } from '@/lib/types'
import { sanitizeCanvasState } from '@/lib/canvas/state-validation'
import type { CanvasRenderModel } from '@/lib/canvas/render-model'
import { buildContext } from '@/lib/engine/context'
import { evaluateRules } from '@/lib/engine/evaluator'
import { scoreCandidates } from '@/lib/engine/scoring'
import { selectWinner } from '@/lib/engine/selector'
import type { HistorySummary } from '@/lib/engine/types'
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

const EMPTY_HISTORY: HistorySummary = { recent: [], seenLayouts: new Set(), latestLayoutId: null }

function normalizeExperiences(raw: unknown): Experiences | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Partial<Experiences>
  if (value.enabled !== true || !Array.isArray(value.rules)) return null
  const rules = value.rules.filter((rule): rule is Experiences['rules'][number] =>
    !!rule && typeof rule === 'object' &&
    typeof rule.id === 'string' &&
    !!rule.then && typeof rule.then === 'object' &&
    typeof rule.then.layoutId === 'string' &&
    rule.when !== undefined && rule.when !== null && typeof rule.when === 'object')
  if (rules.length === 0) return null
  const settings = value.settings && typeof value.settings === 'object'
    ? value.settings
    : { schoolHolidays: [] }
  return {
    enabled: true,
    rules,
    settings: {
      schoolHolidays: Array.isArray(settings.schoolHolidays) ? settings.schoolHolidays : [],
      ...(typeof settings.timezone === 'string' ? { timezone: settings.timezone } : {}),
    },
  }
}

function experienceLayout(
  layouts: Layout[],
  nowMs: number,
  experiences: Experiences,
): Layout | null {
  try {
    const context = buildContext({ experiences } as FrameStore, new Date(nowMs))
    const layoutIds = new Set(layouts.map((layout) => layout.id))
    const evaluated = evaluateRules(experiences.rules.filter((rule) => layoutIds.has(rule.then.layoutId)), context)
    if (evaluated.length === 0) return null
    const winner = selectWinner(scoreCandidates(evaluated, EMPTY_HISTORY, '', nowMs))
    return winner ? layouts.find((layout) => layout.id === winner.layoutId) ?? null : null
  } catch {
    return null
  }
}

function rawTimezone(store: { experiences?: { settings?: { timezone?: unknown } } } | null | undefined): string | undefined {
  const timezone = store?.experiences?.settings?.timezone
  return typeof timezone === 'string' && timezone.trim() ? resolveTimezone(timezone) : undefined
}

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
  const timezone = rawTimezone(raw)
  const resolved = resolveDisplay(
    { activeId: raw?.activeId ?? null, layouts, schedule: normalizeSchedule(raw?.schedule) },
    clockParts(new Date(nowMs), timezone),
  )
  let layout = resolved.layout ?? null
  const experiences = normalizeExperiences(raw?.experiences)
  if (experiences) {
    const experience = experienceLayout(layouts, nowMs, experiences)
    if (experience) layout = experience
  }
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

function hasSlot(deployment: CanvasDeployment | null | undefined): deployment is CanvasDeployment {
  return !!deployment && Array.isArray(deployment.config?.slots) &&
    deployment.config.slots.some((slot) => slot?.id === deployment.slotId)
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
  const liveTakeover = deployment &&
    canvasNowMs >= deployment.effectiveAt &&
    (deployment.releaseAt === null || canvasNowMs < deployment.releaseAt)
    ? deployment
    : null
  const identify = model.identify && model.identify.until > canvasNowMs ? model.identify : null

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
