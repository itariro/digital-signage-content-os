import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sampleFrom } from '@/lib/canvas/clock'
import { getCanvasClock, recordClockSample, resetClockSamples } from '@/lib/canvas/clock-service'
import { getDisplayReport, recordDisplayReport, resetDisplayReport } from '@/lib/canvas/reporter'

describe('clock service', () => {
  beforeEach(() => resetClockSamples())

  it('reports the system clock until a sample arrives', () => {
    expect(getCanvasClock().source).toBe('system')
    recordClockSample(sampleFrom(1_000, 1_100, 1_050))
    const clock = getCanvasClock(2_000)
    expect(clock.source).toBe('console')
    expect(clock.sampledAt).not.toBeNull()
    expect(Number.isFinite(clock.offsetMs)).toBe(true)
  })

  it('ignores null samples', () => {
    recordClockSample(null)
    expect(getCanvasClock().source).toBe('system')
  })

  it('keeps the last offset when samples become stale', () => {
    recordClockSample({ at: 1_000, rttMs: 20, offsetMs: 500 })
    const clock = getCanvasClock(200_000)
    expect(clock.offsetMs).toBe(500)
    expect(clock.quality).toBe('poor')
    expect(clock.source).toBe('console')
  })
})

describe('display reporter', () => {
  beforeEach(() => resetDisplayReport())

  it('keeps the last report per instance', () => {
    expect(getDisplayReport('frame-a')).toBeNull()
    recordDisplayReport('frame-a', { appliedRevision: 4, viewportW: 1080, viewportH: 1920, fpsAvg: 29.5 })
    expect(getDisplayReport('frame-a')).toEqual({ appliedRevision: 4, viewportW: 1080, viewportH: 1920, fpsAvg: 29.5 })
    expect(getDisplayReport('frame-b')).toBeNull()
  })
})

describe('shared state across module instances', () => {
  afterEach(async () => {
    const { resetClockSamples } = await import('@/lib/canvas/clock-service')
    resetClockSamples()
    const { resetDisplayReport } = await import('@/lib/canvas/reporter')
    resetDisplayReport()
  })

  it('shares recorded clock samples with a separately loaded module instance', async () => {
    const recorder = await import('@/lib/canvas/clock-service')
    recorder.recordClockSample({ at: 1_000, rttMs: 20, offsetMs: 500 })

    vi.resetModules()
    const reader = await import('@/lib/canvas/clock-service')
    expect(reader.getCanvasClock(2_000)).toMatchObject({ source: 'console', offsetMs: 500 })
  })

  it('shares display reports with a separately loaded module instance', async () => {
    const reporter = await import('@/lib/canvas/reporter')
    const report = { appliedRevision: 4, viewportW: 1080, viewportH: 1920, fpsAvg: 29.5 }
    reporter.recordDisplayReport('frame-a', report)

    vi.resetModules()
    const reader = await import('@/lib/canvas/reporter')
    expect(reader.getDisplayReport('frame-a')).toEqual(report)
  })
})
