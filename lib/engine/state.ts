import { createHash } from 'node:crypto'
import type { DisplayDecision, ExperienceContext, HistorySummary } from './types'
import type { FrameStore } from '../types'
import { buildContext } from './context'
import { evaluateRules } from './evaluator'
import { scoreCandidates } from './scoring'
import { selectWinner } from './selector'
import { readStore } from '../store'
import { fetchWeather } from '../weather'
import { queryHistory, recordDecision, pruneHistory } from '../db'
import { clockParts, resolveDisplay, resolveStoreTimezone } from '../schedule'
import { frameHostTimezone, parseZonedWallTime } from '../zoned-time'
import { getDatabaseMode } from '../db/mode'

/** Points a challenger must beat the incumbent by before the engine switches. */
const INCUMBENT_HYSTERESIS = 25

export class FrameNotFoundError extends Error {
  constructor(frameId: string) {
    super(`Frame "${frameId}" not found`)
    this.name = 'FrameNotFoundError'
  }
}

export function log(level: 'info' | 'warn' | 'error', message: string, meta?: Record<string, unknown>) {
  const line = JSON.stringify({ level, message, ...meta, timestamp: new Date().toISOString() })
  if (level === 'error') console.error(line)
  else if (level === 'warn') console.warn(line)
  else console.log(line)
}

function decisionId(
  ruleId: string | null,
  layoutId: string,
  state: string,
  bobExpression?: string,
  bobSpeech?: string
): string {
  return createHash('sha256')
    .update(JSON.stringify([ruleId, layoutId, state, bobExpression ?? null, bobSpeech ?? null]))
    .digest('hex')
    .slice(0, 16)
}

/** The ambient decision returned when no experience rule matches. */
function fallbackDecision(layoutId: string, time: Date): DisplayDecision {
  return {
    id: decisionId(null, layoutId, 'ambient'),
    state: 'ambient',
    layoutId,
    bob: null,
    priority: 0,
    score: 0,
    reason: 'Schedule',
    ruleId: null,
    durationMs: 0,
    generatedAt: time.toISOString(),
  }
}

export interface GetDecisionOptions {
  simulatedTime?: Date
  /** Timezone-less wall time interpreted in the frame's configured zone. */
  simulatedWallTime?: string
  /** When false, skip appending to display_history. Defaults to true. */
  recordHistory?: boolean
  /**
   * 'layout' (default) scores as if the winner drives the display — novelty,
   * repetition penalties, incumbent hysteresis. 'notification' scores speech
   * selection only: priority + rule score + weather relevance, with durationMs
   * as the sole cooldown. Used by the Bob bridge on live frames, where layouts
   * are schedule-driven and nothing displays the decision.
   *
   * Coupling to note: this only changes *scoring*. When recordHistory is true
   * (the live default) a notification-mode win is still appended to
   * display_history, so it feeds later layout-mode repetition penalties and
   * incumbent hysteresis for the same frame. Display history and speech history
   * share one table; splitting them is the ledger's open work.
   */
  selection?: 'layout' | 'notification'
  /**
   * Preview-only: evaluate against these experiences instead of the stored
   * ones. Lets the editor preview unsaved drafts.
   */
  experiencesOverride?: FrameStore['experiences']
  /**
   * Read-only observers such as the frame directory should report the rule the
   * display just recorded while its duration window is still active, instead
   * of putting it on cooldown and falling back to the schedule.
   */
  preferActiveDecision?: boolean
}

export interface GetDecisionResult {
  decision: DisplayDecision
  context: ExperienceContext
  store: FrameStore
}

export async function getDecision(
  frameId: string,
  now: Date = new Date(),
  options?: GetDecisionOptions
): Promise<GetDecisionResult> {
  const storedStore = await readStore(frameId)
  if (!storedStore) throw new FrameNotFoundError(frameId)
  // Preview drafts evaluate against the caller's experiences without any write.
  const store = options?.experiencesOverride
    ? { ...storedStore, experiences: options.experiencesOverride }
    : storedStore

  // One resolved timezone for both context and schedule fallback (spec §4.3).
  // Schedule timezone wins; kiosks fall back to the host OS zone, hosted
  // consoles require an explicit zone (or stay on UTC).
  const timezone = resolveStoreTimezone(store, frameHostTimezone(getDatabaseMode()))
  const time = options?.simulatedWallTime
    ? parseZonedWallTime(options.simulatedWallTime, timezone) ?? new Date(`${options.simulatedWallTime}Z`)
    : options?.simulatedTime || now

  const layout = store.layouts.find(l => l.id === store.activeId) || store.layouts[0]
  const fetched = layout
    ? await fetchWeather(layout.settings.lat, layout.settings.lon, layout.settings.units)
    : undefined
  // Spec §10: weather unavailable => context.weather undefined, weather rules do
  // not match. A sample/fabricated reading must never drive a decision.
  const weather = fetched && !fetched.sample ? fetched : undefined

  const context = buildContext(store, time, weather)

  if (!store.experiences.enabled) {
    await pruneHistorySafely(frameId)
    return { decision: fallbackDecision(resolveFallbackLayout(store, time, timezone), time), context, store }
  }

  const layoutIds = new Set(store.layouts.map(l => l.id))
  const eligibleRules = store.experiences.rules.filter(r => layoutIds.has(r.then.layoutId))
  const evaluated = evaluateRules(eligibleRules, context)

  const maxDurationMs = eligibleRules.reduce((max, rule) => Math.max(max, rule.then.durationMs), 0)
  const windowMs = Math.max(120 * 60 * 1000, maxDurationMs)
  let history: HistorySummary = { recent: [], seenLayouts: new Set(), latestLayoutId: null }
  try {
    history = await queryHistory(frameId, time, windowMs)
  } catch (error) {
    log('error', 'Failed to query history', { frameId, error: String(error) })
  }

  if (options?.preferActiveDecision) {
    const latest = history.recent.toSorted((a, b) => b.shownAt.getTime() - a.shownAt.getTime())[0]
    const rule = latest?.ruleId ? eligibleRules.find((candidate) => candidate.id === latest.ruleId) : undefined
    const duration = rule?.then.durationMs ?? 0
    const elapsed = latest ? time.getTime() - latest.shownAt.getTime() : -1
    if (rule && duration > 0 && elapsed >= 0 && elapsed < duration && evaluateRules([rule], context).length > 0) {
      return {
        decision: {
          id: decisionId(rule.id, rule.then.layoutId, rule.then.state, rule.then.bob?.expression, rule.then.bob?.speech),
          state: rule.then.state,
          layoutId: rule.then.layoutId,
          bob: rule.then.bob,
          priority: rule.priority,
          score: 0,
          reason: rule.then.reason || rule.name,
          ruleId: rule.id,
          durationMs: rule.then.durationMs,
          generatedAt: time.toISOString(),
        },
        context,
        store,
      }
    }
  }

  const incumbent = history.latestLayoutId ?? ''
  const notificationMode = options?.selection === 'notification'
  const scored = scoreCandidates(evaluated, history, incumbent, time.getTime(), options?.selection ?? 'layout')
  const winner = selectWinner(
    scored,
    notificationMode ? {} : { incumbentLayoutId: incumbent, hysteresis: INCUMBENT_HYSTERESIS },
  )

  if (!winner) {
    await pruneHistorySafely(frameId)
    return { decision: fallbackDecision(resolveFallbackLayout(store, time, timezone), time), context, store }
  }

  const rule = winner.rule
  const decision: DisplayDecision = {
    id: decisionId(rule.id, rule.then.layoutId, rule.then.state, rule.then.bob?.expression, rule.then.bob?.speech),
    state: rule.then.state,
    layoutId: rule.then.layoutId,
    bob: rule.then.bob,
    priority: rule.priority,
    score: winner.score,
    reason: rule.then.reason || rule.name,
    ruleId: rule.id,
    durationMs: rule.then.durationMs,
    generatedAt: time.toISOString(),
  }

  if (options?.recordHistory !== false) {
    try {
      // Prune and append run in one transaction (spec §5.2).
      await recordDecision(frameId, decision, new Date())
    } catch (error) {
      log('error', 'Failed to record decision', { frameId, error: String(error) })
    }
  }

  return { decision, context, store }
}

/** Prunes expired history without letting a DB failure break the decision. */
async function pruneHistorySafely(frameId: string): Promise<void> {
  try {
    await pruneHistory(frameId)
  } catch (error) {
    log('error', 'Failed to prune history', { frameId, error: String(error) })
  }
}

/**
 * Resolves the ambient layout from the schedule, delegating to the same
 * resolution used by the display renderer (`resolveDisplay`) so overnight
 * windows, deleted layouts, and timezones behave consistently.
 */
function resolveFallbackLayout(store: FrameStore, time: Date, timezone?: string): string {
  const resolved = resolveDisplay(store, clockParts(time, timezone))
  return resolved.layout?.id ?? store.activeId ?? ''
}
