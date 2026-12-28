import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSerialTimer } from '@/lib/canvas/serial-timer'

afterEach(() => {
  vi.useRealTimers()
})

describe('createSerialTimer', () => {
  it('runs serially and uses the returned delay', async () => {
    vi.useFakeTimers()
    const timer = createSerialTimer()
    let calls = 0
    timer.start(async () => {
      calls += 1
      return 2_000
    })
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toBe(1)
    await vi.advanceTimersByTimeAsync(1_999)
    expect(calls).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(calls).toBe(2)
    timer.stop()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(calls).toBe(2)
  })

  it('reports failures with increasing counts and can stop on null', async () => {
    vi.useFakeTimers()
    const timer = createSerialTimer()
    const seen: string[] = []
    const counts: number[] = []
    timer.start(async () => {
      seen.push('run')
      throw new Error('down')
    }, {
      onError: () => { seen.push('error') },
      errorDelayMs: (failures) => {
        counts.push(failures)
        return failures < 2 ? 1_000 : null
      },
    })
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(seen).toEqual(['run', 'error', 'run', 'error'])
    expect(counts).toEqual([1, 2])
    await vi.advanceTimersByTimeAsync(10_000)
    expect(seen).toHaveLength(4)
  })

  it('ignores a stale resolution from a stopped run when counting failures', async () => {
    vi.useFakeTimers()
    const timer = createSerialTimer()
    let resolveOld!: () => void
    timer.start(() => {
      return new Promise<number>((resolve) => {
        resolveOld = () => resolve(1_000)
      })
    })
    await vi.advanceTimersByTimeAsync(0)
    timer.stop()

    const counts: number[] = []
    let newCalls = 0
    timer.start(async () => {
      newCalls += 1
      throw new Error('new failing run')
    }, {
      onError: () => {},
      errorDelayMs: (failures) => {
        counts.push(failures)
        return failures < 2 ? 1_000 : null
      },
    })
    await vi.advanceTimersByTimeAsync(0)
    expect(counts).toEqual([1])

    resolveOld()
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(newCalls).toBe(2)
    expect(counts).toEqual([1, 2])
  })

  it('ignores a stale rejection from a stopped run and does not invoke its error callback', async () => {
    vi.useFakeTimers()
    const timer = createSerialTimer()
    let rejectOld!: (error: Error) => void
    let oldErrors = 0
    timer.start(() => {
      return new Promise<number>((_resolve, reject) => {
        rejectOld = reject
      })
    }, {
      onError: () => { oldErrors += 1 },
      errorDelayMs: () => null,
    })
    await vi.advanceTimersByTimeAsync(0)
    timer.stop()

    const counts: number[] = []
    timer.start(async () => {
      throw new Error('new failing run')
    }, {
      onError: () => {},
      errorDelayMs: (failures) => {
        counts.push(failures)
        return failures < 2 ? 1_000 : null
      },
    })
    await vi.advanceTimersByTimeAsync(0)
    expect(counts).toEqual([1])

    rejectOld(new Error('old failure'))
    await vi.advanceTimersByTimeAsync(0)
    expect(oldErrors).toBe(0)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(counts).toEqual([1, 2])
  })

  it('ignores a second start while a run is in flight and drops a stopped run', async () => {
    vi.useFakeTimers()
    const timer = createSerialTimer()
    let release!: () => void
    let calls = 0
    timer.start(() => {
      calls += 1
      return new Promise<number>((resolve) => {
        release = () => resolve(1_000)
      })
    })
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toBe(1)
    timer.start(async () => {
      calls += 10
      return 1_000
    })
    expect(calls).toBe(1)
    timer.stop()
    release()
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(calls).toBe(1)
  })
})
