// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import { SYSTEM_CLOCK, type CanvasClock } from '@/lib/canvas/clock'
import { useCanvasClock, type FrameClockSample, type SyncedClock } from '@/components/frame/canvas/use-canvas-clock'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

function clock(offsetMs: number): CanvasClock {
  return {
    offsetMs,
    uncertaintyMs: 5,
    quality: 'good',
    source: 'console',
    sampledAt: 1,
  }
}

function Probe({ value, frameClock }: { value: CanvasClock; frameClock?: FrameClockSample | null }) {
  const synced = useCanvasClock(value, frameClock)
  latest = synced
  return <span data-testid="now">{synced.now()}</span>
}

let latest: SyncedClock | null = null

describe('useCanvasClock', () => {
  it('uses a console estimate on the render that first receives it', () => {
    vi.setSystemTime(new Date(1_000_000))
    const view = render(<Probe value={SYSTEM_CLOCK} />)
    expect(Number(view.getByTestId('now').textContent)).toBe(1_000_000)

    view.rerender(<Probe value={clock(5_000)} />)
    expect(Number(view.getByTestId('now').textContent)).toBe(1_005_000)
  })

  it('slews later target changes without waiting for another render', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(1_000_000))
    const view = render(<Probe value={clock(0)} />)
    view.rerender(<Probe value={clock(10)} />)
    act(() => {
      vi.advanceTimersByTime(1_250)
    })
    const nowMs = Date.now()
    const rendered = latest!.now()
    expect(rendered).toBeGreaterThan(nowMs)
    expect(rendered).toBeLessThan(nowMs + 10)
    act(() => {
      vi.advanceTimersByTime(6_000)
    })
    expect(latest!.now()).toBe(Date.now() + 10)
  })

  it('moves the browser clock to the frame host before applying the console offset', () => {
    vi.setSystemTime(new Date(1_000_000))
    const frameClock = { frameTimeMs: 950_000, receivedAtMs: 1_000_000 }
    const view = render(<Probe value={clock(5_000)} frameClock={frameClock} />)
    // Browser clock: 1,000,000. Frame host: -50,000. Console: +5,000.
    expect(Number(view.getByTestId('now').textContent)).toBe(955_000)
  })

  it('corrects a frame clock sample that arrives after the system clock render', () => {
    vi.setSystemTime(new Date(1_000_000))
    const view = render(<Probe value={SYSTEM_CLOCK} />)
    expect(Number(view.getByTestId('now').textContent)).toBe(1_000_000)

    const frameClock = { frameTimeMs: 2_000_000, receivedAtMs: 1_000_000 }
    view.rerender(<Probe value={clock(5_000)} frameClock={frameClock} />)
    // Browser clock: 1,000,000. Frame host: +1,000,000. Console: +5,000.
    expect(Number(view.getByTestId('now').textContent)).toBe(2_005_000)
  })

  it('compensates for request latency using the request midpoint', () => {
    vi.setSystemTime(new Date(1_000_000))
    const frameClock = {
      frameTimeMs: 1_000_000,
      requestedAtMs: 999_800,
      receivedAtMs: 1_000_200,
    }
    const view = render(<Probe value={clock(5_000)} frameClock={frameClock} />)
    // Frame host and browser agree at the midpoint, so only the console offset applies.
    expect(Number(view.getByTestId('now').textContent)).toBe(1_005_000)
  })
})
