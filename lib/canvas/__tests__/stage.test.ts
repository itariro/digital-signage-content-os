import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CanvasTakeover } from '@/lib/canvas/takeover'
import { canvasLoopKey, fitScale, quantizeSceneTimeMs, scheduleCanvasDeadline } from '@/lib/canvas/stage'

function takeover(revision = 3, slotId = 'a'): CanvasTakeover {
  return {
    deployment: {
      canvasId: 'wall',
      revision,
      effectiveAt: 1_000,
      releaseAt: null,
      slotId,
      config: { maxFps: 30 },
      album: null,
    },
    geometry: { width: 1080, height: 1920, slots: [], gaps: [] },
    slot: { slotId, index: 0, marker: 1, x: 0, y: 0, w: 1080, h: 1920, scale: 1 },
  } as unknown as CanvasTakeover
}

describe('fitScale', () => {
  it('fits a slot inside the viewport without cropping', () => {
    expect(fitScale(1080, 1920, 1080, 1920)).toBe(1)
    expect(fitScale(1080, 1920, 1920, 1080)).toBe(0.5625)
    expect(fitScale(540, 960, 1080, 1920)).toBe(2)
  })

  it('returns zero before the viewport is known', () => {
    expect(fitScale(1080, 1920, 0, 0)).toBe(0)
    expect(fitScale(0, 1920, 1080, 1920)).toBe(0)
  })
})

describe('quantizeSceneTimeMs', () => {
  it('snaps scene time to a shared frame grid anchored at the deployment origin', () => {
    expect(quantizeSceneTimeMs(0, 30)).toBe(0)
    expect(quantizeSceneTimeMs(20, 30)).toBe(0)
    expect(quantizeSceneTimeMs(34, 30)).toBeCloseTo(1000 / 30)
    expect(quantizeSceneTimeMs(1_000, 24)).toBeCloseTo(1_000)
  })

  it('leaves pre-roll time and invalid values unchanged', () => {
    expect(quantizeSceneTimeMs(-5, 30)).toBe(-5)
    expect(quantizeSceneTimeMs(Number.NaN, 30)).toBeNaN()
    expect(quantizeSceneTimeMs(50, 0)).toBeCloseTo(1000 / 30)
  })
})

describe('scheduleCanvasDeadline', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('clamps deadlines beyond the browser timer limit and re-arms the remainder', () => {
    const scheduled: number[] = []
    const callbacks: Array<() => void> = []
    let now = 0
    const deadline = 2_147_483_647 + 1_000
    let due = 0
    const cancel = scheduleCanvasDeadline({
      deadline,
      syncedNow: () => now,
      setTimer: (cb, delayMs) => {
        callbacks.push(cb)
        scheduled.push(delayMs)
        return scheduled.length
      },
      clearTimer: () => {},
      onDue: () => { due++ },
    })
    const fireLatest = () => {
      const callback = callbacks.at(-1)
      if (!callback) throw new Error('timer was not set')
      callback()
    }

    expect(scheduled).toEqual([2_147_483_647])
    now = 2_147_483_647
    fireLatest()
    expect(scheduled).toEqual([2_147_483_647, 1_000])
    now = deadline
    fireLatest()
    expect(due).toBe(1)
    cancel()
  })

  it('waits for the remaining time when the synced clock drops before the timer fires', () => {
    vi.useFakeTimers()
    let skew = 0
    const deadline = Date.now() + 1_000
    let due = 0
    const cancel = scheduleCanvasDeadline({
      deadline,
      syncedNow: () => Date.now() + skew,
      setTimer: (callback, delayMs) => setTimeout(callback, delayMs),
      clearTimer: (handle) => clearTimeout(handle),
      onDue: () => { due++ },
    })

    skew = -400
    vi.advanceTimersByTime(1_000)
    expect(due).toBe(0)

    vi.advanceTimersByTime(399)
    expect(due).toBe(0)
    vi.advanceTimersByTime(1)
    expect(due).toBe(1)
    cancel()
  })
})

describe('canvasLoopKey', () => {
  it('stays stable when the same takeover is rebuilt', () => {
    expect(canvasLoopKey(takeover())).toBe(canvasLoopKey(takeover()))
  })

  it('changes when the deployment or slot changes but not when the clock estimate changes', () => {
    const base = canvasLoopKey(takeover())
    expect(canvasLoopKey(takeover(4))).not.toBe(base)
    expect(canvasLoopKey(takeover(3, 'b'))).not.toBe(base)
  })
})
