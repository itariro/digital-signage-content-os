import { sampleFrom, sampleFromExchange, type ClockSample } from './clock'
import { recordClockSample } from './clock-service'
import { createSerialTimer } from './serial-timer'

export const CLOCK_PROBE_INTERVAL_MS = 2_000
export const CLOCK_PROBE_TIMEOUT_MS = 3_000

export type ClockProbeOptions = {
  fetchImpl?: typeof fetch
  now?: () => number
  timeoutMs?: number
  token?: string
}

export type ClockProbeTimerOptions = ClockProbeOptions & {
  intervalMs?: number
  record?: (sample: ClockSample | null) => void
}

type TimeResponse = {
  t?: unknown
  receivedAt?: unknown
  sentAt?: unknown
}

/** One tiny request to the console clock route, separate from sync pulls. */
export async function probeConsoleClock(endpoint: string, options: ClockProbeOptions = {}): Promise<ClockSample | null> {
  const fetchImpl = options.fetchImpl ?? fetch
  const now = options.now ?? Date.now
  const timeoutMs = options.timeoutMs ?? CLOCK_PROBE_TIMEOUT_MS
  const base = endpoint.replace(/\/$/, '')

  const probe = async (path: string, token?: string): Promise<{ retry: boolean; sample: ClockSample | null }> => {
    const t0 = now()
    try {
      const headers: Record<string, string> = { 'Cache-Control': 'no-cache' }
      if (token) headers.Authorization = `Bearer ${token}`
      const res = await fetchImpl(`${base}${path}`, {
        cache: 'no-store',
        headers,
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (token && (res.status === 404 || res.status === 405)) return { retry: true, sample: null }
      if (!res.ok) return { retry: false, sample: null }
      const body = await res.json() as TimeResponse
      const t1 = now()
      if (typeof body.receivedAt === 'number' && typeof body.sentAt === 'number') {
        return { retry: false, sample: sampleFromExchange(t0, t1, body.receivedAt, body.sentAt) }
      }
      if (typeof body.t === 'number') return { retry: false, sample: sampleFrom(t0, t1, body.t) }
      return { retry: false, sample: null }
    } catch {
      return { retry: false, sample: null }
    }
  }

  if (options.token) {
    const authenticated = await probe('/api/sync/time', options.token)
    if (!authenticated.retry) return authenticated.sample
  }
  return (await probe('/api/time')).sample
}

const probeTimer = createSerialTimer()

export function startClockProbe(config: { endpoint: string; token?: string }, options: ClockProbeTimerOptions = {}): void {
  const intervalMs = Math.max(1, options.intervalMs ?? CLOCK_PROBE_INTERVAL_MS)
  const record = options.record ?? recordClockSample
  const probeOptions: ClockProbeOptions = {
    fetchImpl: options.fetchImpl,
    now: options.now,
    timeoutMs: options.timeoutMs,
    token: options.token ?? config.token,
  }

  probeTimer.start(async () => {
    let sample: ClockSample | null = null
    try {
      sample = await probeConsoleClock(config.endpoint, probeOptions)
    } catch {
      sample = null
    }
    record(sample)
    return intervalMs
  })
}

export function stopClockProbe(): void {
  probeTimer.stop()
}
