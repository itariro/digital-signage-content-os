// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import { SYSTEM_CLOCK, type CanvasClock } from '@/lib/canvas/clock'
import { useCanvasClock, type SyncedClock } from '@/components/frame/canvas/use-canvas-clock'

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

function Probe({ value }: { value: CanvasClock }) {
  const synced = useCanvasClock(value)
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
})
