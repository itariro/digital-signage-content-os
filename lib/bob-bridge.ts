import { nanoid } from 'nanoid'
import type { BobExpression, DisplayDecision, DisplayState, FrameNotification, FrameStore } from './types'
import {
  BOB_EVENT_KEY_PREFIX,
  NOTIFICATION_DEFAULT_DURATION,
  clampNotificationDuration,
  normalizeFrameNotifications,
  notificationIsExpired,
  notificationKey,
} from './notifications'
import { createTtlCache } from './ttl-cache'
import { getDecision, log } from './engine/state'

export const DEFAULT_BOB_THROTTLE_MS = 60_000

/**
 * Floor for a Bob speech card's on-screen time. The bridge publishes at most
 * once per throttle window (60s), so a card that expires sooner leaves a long
 * dead gap before the next tick can re-publish it. Floored to ~25s, a matching
 * rule's speech is present a little under half the time instead of flashing.
 */
export const BOB_CARD_MIN_DURATION_MS = 25_000

/**
 * Maps the engine's display state onto main's notification variants.
 * A 'reminder' bob expression takes precedence: DisplayState has no
 * 'reminder' member, but reminder-like Bob content should use the
 * reminder variant (longest non-error duration, reminder icon).
 */
export function bobVariantFor(state: DisplayState, expression?: BobExpression): FrameNotification['variant'] {
  if (expression === 'reminder') return 'reminder'
  switch (state) {
    case 'celebration':
      return 'success'
    case 'action':
      return 'warning'
    default:
      return 'info'
  }
}

export interface BobBridgeDeps {
  getDecision: (frameId: string) => Promise<{ decision: DisplayDecision; store: FrameStore }>
  now?: () => number
  throttleMs?: number
}

/**
 * Overlay ephemeral Bob speech cards onto a store response without persisting
 * them. Overlay cards replace any persisted card with the same eventKey, and
 * operator-created notifications stay untouched.
 */
export function applyBobOverlay(store: FrameStore, overlay: FrameNotification[]): FrameStore {
  if (!overlay.length) return store
  const overlayKeys = new Set(overlay.map(notificationKey))
  const current = (store.notifications ?? []).filter((n) => !overlayKeys.has(notificationKey(n)))
  return {
    ...store,
    notifications: normalizeFrameNotifications([...overlay, ...current]),
  }
}

/**
 * Drives the Bob engine for live frames. Frames poll /api/store every ~3s; the
 * route calls tick(frameId) without awaiting. The tick is throttled and
 * single-flight per frame so display_history is written at roughly the cadence
 * the engine was designed for, and exposes bob.speech as an ephemeral frame
 * notification when a new decision wins — re-published each time the card
 * expires (client replaces it by identical eventKey, so nothing stacks).
 * Bob cards are never written to frame_documents, so they do not bump sync
 * revisions or enqueue changes.
 */
export function createBobBridge(deps: BobBridgeDeps) {
  const now = deps.now ?? (() => Date.now())
  const throttle = createTtlCache<boolean>(deps.throttleMs ?? DEFAULT_BOB_THROTTLE_MS, now)
  const inFlight = new Set<string>()
  const lastPublishedDecisionId = new Map<string, string>()
  const lastPublishedAt = new Map<string, number>()
  const published = new Map<string, FrameNotification>()
  const counters = { ticks: 0, throttleSkips: 0, inflightSkips: 0, evaluations: 0, publishes: 0, failures: 0 }
  let lastTickAt: number | null = null

  function overlay(frameId: string): FrameNotification[] {
    const card = published.get(frameId)
    if (!card) return []
    if (notificationIsExpired(card, now())) return []
    return [card]
  }

  async function tick(frameId: string): Promise<void> {
    counters.ticks++
    lastTickAt = now()
    if (inFlight.has(frameId)) {
      counters.inflightSkips++
      return
    }
    if (throttle.get(frameId)) {
      counters.throttleSkips++
      return
    }
    inFlight.add(frameId)
    throttle.set(frameId, true)
    try {
      const { decision, store } = await deps.getDecision(frameId)
      counters.evaluations++
      const speech = decision.bob?.speech?.trim()
      if (!speech) return

      const ruleName = store.experiences.rules.find((r) => r.id === decision.ruleId)?.name
      // Bob card durations are floored to a display minimum (a rule's durationMs
      // is the engine's dwell window, often 0 for new rules, not a display
      // preference), kept above the variant default so the card is never a
      // flash, and clamped to the renderer's maximum.
      const variant = bobVariantFor(decision.state, decision.bob?.expression)
      const durationMs = clampNotificationDuration(
        Math.max(decision.durationMs, NOTIFICATION_DEFAULT_DURATION[variant], BOB_CARD_MIN_DURATION_MS),
      )
      // The same winning decision keeps its id; once the published card has
      // expired, re-publish it so the speech reappears on the next tick while
      // the rule matches (client replaces the card by identical eventKey, so
      // nothing stacks and re-publishing identical content is invisible).
      if (lastPublishedDecisionId.get(frameId) === decision.id) {
        const publishedAt = lastPublishedAt.get(frameId) ?? 0
        if (now() < publishedAt + durationMs) return
      }
      const notification: FrameNotification = {
        id: nanoid(12),
        title: ruleName?.trim() || decision.reason,
        message: speech,
        variant,
        durationMs,
        createdAt: new Date(now()).toISOString(),
        eventKey: `${BOB_EVENT_KEY_PREFIX}${decision.ruleId}`,
      }
      published.set(frameId, notification)
      lastPublishedDecisionId.set(frameId, decision.id)
      lastPublishedAt.set(frameId, now())
      counters.publishes++
    } catch (error) {
      counters.failures++
      log('error', 'Bob bridge tick failed', { frameId, error: String(error) })
    } finally {
      inFlight.delete(frameId)
    }
  }

  return {
    tick,
    overlay,
    stats: () => ({ ...counters, lastTickAt: lastTickAt === null ? null : new Date(lastTickAt).toISOString() }),
  }
}

const defaultBridge = createBobBridge({
  // The real getDecision also returns context; the bridge only needs decision + store.
  getDecision: (frameId) => getDecision(frameId, undefined, { selection: 'notification' }),
})

/** Fire-and-forget engine tick for a frame; the returned promise never rejects. */
export function tickBobEngine(frameId: string): Promise<void> {
  return defaultBridge.tick(frameId)
}

/** Ephemeral Bob speech cards for the /api/store overlay. */
export function getBobNotifications(frameId: string): FrameNotification[] {
  return defaultBridge.overlay(frameId)
}

/** Diagnostics for /api/health: counters plus the last tick time. */
export function getBobBridgeStats() {
  return defaultBridge.stats()
}
