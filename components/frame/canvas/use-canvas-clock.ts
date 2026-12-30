'use client'

import { useCallback, useEffect, useRef } from 'react'
import { slewOffset, type CanvasClock } from '@/lib/canvas/clock'

const SLEW_TICK_MS = 250

export type SyncedClock = {
  /** Local OS time plus the slewed console offset. */
  now: () => number
}

export type FrameClockSample = {
  /** Frame-host clock when the snapshot was produced. */
  frameTimeMs: number
  /** Browser clock when that snapshot arrived. */
  receivedAtMs: number
  /** Browser clock when the snapshot request started. */
  requestedAtMs?: number
}

function frameSkewMs(sample?: FrameClockSample | null): number {
  if (!sample) return 0
  const { frameTimeMs, receivedAtMs, requestedAtMs } = sample
  if (!Number.isFinite(frameTimeMs) || !Number.isFinite(receivedAtMs)) return 0
  if (
    requestedAtMs !== undefined &&
    Number.isFinite(requestedAtMs) &&
    requestedAtMs <= receivedAtMs
  ) {
    // The frame clock is sampled somewhere during the request. Use the
    // request midpoint so round-trip latency and parsing are not mistaken
    // for a clock skew.
    return frameTimeMs - (requestedAtMs + receivedAtMs) / 2
  }
  return frameTimeMs - receivedAtMs
}

/**
 * Canvas/console time for this browser. Correction order: move the browser
 * clock to the frame-host clock (the offset measured by the clock probe is
 * relative to the frame host), then apply the console offset if sampled.
 */
export function useCanvasClock(clock: CanvasClock, frameClock?: FrameClockSample | null): SyncedClock {
  // With a disciplined OS clock, a browser on the frame itself shares that clock,
  // so measuring it against the local server would only add request noise.
  const sharesOsClock = Boolean(clock.osDisciplined) && typeof window !== 'undefined'
    && ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)
  const targetOffset = (sharesOsClock ? 0 : frameSkewMs(frameClock)) + (clock.source === 'console' ? clock.offsetMs : 0)
  const configured = clock.source === 'console' || frameClock != null
  const targetRef = useRef(targetOffset)
  const appliedRef = useRef(configured ? targetOffset : 0)
  const initializedRef = useRef(configured)
  const lastTickRef = useRef<number | null>(null)

  if (!initializedRef.current && configured) {
    targetRef.current = targetOffset
    appliedRef.current = targetOffset
    initializedRef.current = true
    lastTickRef.current = null
  }

  useEffect(() => {
    targetRef.current = targetOffset
  }, [targetOffset])

  useEffect(() => {
    const id = window.setInterval(() => {
      const local = Date.now()
      const dt = lastTickRef.current === null ? 0 : local - lastTickRef.current
      lastTickRef.current = local
      appliedRef.current = slewOffset(appliedRef.current, targetRef.current, dt)
    }, SLEW_TICK_MS)
    return () => window.clearInterval(id)
  }, [])

  const now = useCallback(() => Date.now() + appliedRef.current, [])
  return { now }
}
