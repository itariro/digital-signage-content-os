// @vitest-environment jsdom
import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useCanvasClock } from '@/components/frame/canvas/use-canvas-clock'
import { SYSTEM_CLOCK } from '@/lib/canvas/clock'
import { getCanvasClock, recordClockSample, resetClockSamples } from '@/lib/canvas/clock-service'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
  resetClockSamples()
})

describe('CANVAS_CLOCK_SOURCE=system', () => {
  it('ignores console samples', () => {
    recordClockSample({ at: 1_000, rttMs: 300, offsetMs: 90 })
    expect(getCanvasClock(1_000).offsetMs).toBe(90)
    vi.stubEnv('CANVAS_CLOCK_SOURCE', 'system')
    expect(getCanvasClock(1_000)).toMatchObject({ offsetMs: 0, source: 'system', osDisciplined: true })
  })

  it('applies no request-timing correction on the frame itself', () => {
    vi.useFakeTimers({ now: 10_000 })
    const sample = { frameTimeMs: 9_080, requestedAtMs: 9_000, receivedAtMs: 9_100 }
    const disciplined = renderHook(() => useCanvasClock({ ...SYSTEM_CLOCK, osDisciplined: true }, sample))
    expect(disciplined.result.current.now()).toBe(10_000)
    const measured = renderHook(() => useCanvasClock(SYSTEM_CLOCK, sample))
    expect(measured.result.current.now()).toBe(10_030)
  })
})
