import { afterEach, describe, expect, it, vi } from 'vitest'
import { probeConsoleClock, startClockProbe, stopClockProbe } from '@/lib/canvas/clock-probe'

afterEach(() => {
  stopClockProbe()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('probeConsoleClock', () => {
  it('uses the server receive and send times', async () => {
    let seen = ''
    const fetchImpl = (async (input: RequestInfo | URL) => {
      seen = String(input)
      return new Response(JSON.stringify({ t: 900, receivedAt: 600, sentAt: 900 }), { status: 200 })
    }) as typeof fetch
    const ticks = [0, 500]
    const sample = await probeConsoleClock('http://console.test/', {
      fetchImpl,
      now: () => ticks.shift()!,
      timeoutMs: 100,
    })
    expect(seen).toBe('http://console.test/api/time')
    expect(sample).toEqual({ at: 500, rttMs: 200, offsetMs: 500 })
  })

  it('falls back to the legacy time field and returns null on failure', async () => {
    const ok = (async () => new Response(JSON.stringify({ t: 1_000 }), { status: 200 })) as typeof fetch
    const ticks = [0, 500]
    const legacy = await probeConsoleClock('http://console.test', {
      fetchImpl: ok,
      now: () => ticks.shift()!,
    })
    expect(legacy).toEqual({ at: 500, rttMs: 500, offsetMs: 750 })

    const down = (async () => { throw new Error('offline') }) as typeof fetch
    expect(await probeConsoleClock('http://console.test', { fetchImpl: down })).toBeNull()
    const badStatus = (async () => new Response('nope', { status: 503 })) as typeof fetch
    expect(await probeConsoleClock('http://console.test', { fetchImpl: badStatus })).toBeNull()
  })
})

describe('startClockProbe', () => {
  it('records samples on an interval and stops cleanly', async () => {
    vi.useFakeTimers()
    let calls = 0
    const recorded: unknown[] = []
    const fetchImpl = (async () => {
      calls++
      return new Response(JSON.stringify({ receivedAt: 100, sentAt: 100 }), { status: 200 })
    }) as typeof fetch
    startClockProbe(
      { endpoint: 'http://console.test' },
      { fetchImpl, intervalMs: 2_000, record: (sample) => recorded.push(sample) },
    )
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toBe(1)
    expect(recorded).toHaveLength(1)

    await vi.advanceTimersByTimeAsync(2_000)
    expect(calls).toBe(2)
    expect(recorded).toHaveLength(2)

    stopClockProbe()
    await vi.advanceTimersByTimeAsync(6_000)
    expect(calls).toBe(2)
  })

  it('ignores a second start while running', async () => {
    vi.useFakeTimers()
    let calls = 0
    const fetchImpl = (async () => {
      calls++
      return new Response(JSON.stringify({ receivedAt: 100, sentAt: 100 }), { status: 200 })
    }) as typeof fetch
    const options = { fetchImpl, intervalMs: 2_000, record: () => {} }
    startClockProbe({ endpoint: 'http://console.test' }, options)
    await vi.advanceTimersByTimeAsync(0)
    startClockProbe({ endpoint: 'http://console.test' }, options)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(calls).toBe(2)
  })
})
