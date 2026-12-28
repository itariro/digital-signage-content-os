'use client'

import { useCallback, useEffect, useRef } from 'react'
import { slewOffset, type CanvasClock } from '@/lib/canvas/clock'

const SLEW_TICK_MS = 250

export type SyncedClock = {
  /** Local OS time plus the slewed console offset. */
  now: () => number
}

export function useCanvasClock(clock: CanvasClock): SyncedClock {
  const configured = clock.source === 'console'
  const targetRef = useRef(configured ? clock.offsetMs : 0)
  const appliedRef = useRef(configured ? clock.offsetMs : 0)
  const initializedRef = useRef(configured)
  const lastTickRef = useRef<number | null>(null)

  if (!initializedRef.current && clock.source === 'console') {
    targetRef.current = clock.offsetMs
    appliedRef.current = clock.offsetMs
    initializedRef.current = true
    lastTickRef.current = null
  }

  useEffect(() => {
    if (clock.source !== 'console') {
      targetRef.current = 0
      return
    }
    targetRef.current = clock.offsetMs
  }, [clock.source, clock.offsetMs])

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
