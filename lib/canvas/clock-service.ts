import { estimate, SYSTEM_CLOCK, type CanvasClock, type ClockSample } from './clock'

export { SYSTEM_CLOCK } from './clock'

// instrumentation and route handlers are bundled separately; share via globalThis
const shared = globalThis as typeof globalThis & { __canvasClockSamples?: ClockSample[] }
const samples: ClockSample[] = (shared.__canvasClockSamples ??= [])
const MAX_SAMPLES = 16

export function recordClockSample(sample: ClockSample | null): void {
  if (!sample) return
  samples.push(sample)
  if (samples.length > MAX_SAMPLES) samples.splice(0, samples.length - MAX_SAMPLES)
}

/** `CANVAS_CLOCK_SOURCE=system` plays from the OS clock instead of the console offset. */
export function usesSystemClock(): boolean {
  return process.env.CANVAS_CLOCK_SOURCE?.trim().toLowerCase() === 'system'
}

export function getCanvasClock(now = Date.now()): CanvasClock {
  if (usesSystemClock()) return { ...SYSTEM_CLOCK, osDisciplined: true }
  const result = estimate(samples, now)
  if (!result) return SYSTEM_CLOCK
  return {
    offsetMs: result.offsetMs,
    uncertaintyMs: result.uncertaintyMs,
    quality: result.quality,
    source: 'console',
    sampledAt: result.sampledAt,
  }
}

export function resetClockSamples(): void {
  samples.length = 0
}
