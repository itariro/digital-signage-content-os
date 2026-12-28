import { sampleFrom, sampleFromExchange, type ClockSample } from './clock'
import { recordClockSample } from './clock-service'

export const CLOCK_PROBE_INTERVAL_MS = 2_000
export const CLOCK_PROBE_TIMEOUT_MS = 3_000

export type ClockProbeOptions = {
  fetchImpl?: typeof fetch
  now?: () => number
  timeoutMs?: number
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
  const t0 = now()
  try {
    const res = await fetchImpl(`${endpoint.replace(/\/$/, '')}/api/time`, {
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache' },
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!res.ok) return null
    const body = await res.json() as TimeResponse
    const t1 = now()
    if (typeof body.receivedAt === 'number' && typeof body.sentAt === 'number') {
      return sampleFromExchange(t0, t1, body.receivedAt, body.sentAt)
    }
    if (typeof body.t === 'number') return sampleFrom(t0, t1, body.t)
    return null
  } catch {
    return null
  }
}

let timer: ReturnType<typeof setTimeout> | null = null
let runningToken: number | null = null
let generation = 0

export function startClockProbe(config: { endpoint: string }, options: ClockProbeTimerOptions = {}): void {
  if (timer !== null || runningToken !== null) return
  const token = generation
  const intervalMs = Math.max(1, options.intervalMs ?? CLOCK_PROBE_INTERVAL_MS)
  const record = options.record ?? recordClockSample
  const probeOptions: ClockProbeOptions = {
    fetchImpl: options.fetchImpl,
    now: options.now,
    timeoutMs: options.timeoutMs,
  }

  const tick = async () => {
    if (token !== generation) return
    timer = null
    runningToken = token
    let sample: ClockSample | null = null
    try {
      sample = await probeConsoleClock(config.endpoint, probeOptions)
    } catch {
      sample = null
    }
    if (token !== generation) {
      if (runningToken === token) runningToken = null
      return
    }
    record(sample)
    if (runningToken === token) runningToken = null
    timer = setTimeout(tick, intervalMs)
  }

  timer = setTimeout(tick, 0)
}

export function stopClockProbe(): void {
  generation += 1
  if (timer !== null) {
    clearTimeout(timer)
    timer = null
  }
  runningToken = null
}
