export type SerialTimerOptions = {
  initialDelayMs?: number
  onError?: (error: unknown) => void
  errorDelayMs?: (failures: number) => number | null
}

export type SerialTimer = {
  start: (run: () => Promise<number | null>, options?: SerialTimerOptions) => void
  stop: () => void
}

/**
 * One timer loop that never overlaps runs. `run` returns the delay before the
 * next run, or null to stop. Stopping invalidates an in-flight run so it
 * cannot schedule another tick.
 */
export function createSerialTimer(): SerialTimer {
  let timer: ReturnType<typeof setTimeout> | null = null
  let runningToken: number | null = null
  let generation = 0
  let failures = 0

  const stop = () => {
    generation += 1
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
    runningToken = null
    failures = 0
  }

  const start = (run: () => Promise<number | null>, options: SerialTimerOptions = {}) => {
    if (timer !== null || runningToken !== null) return
    const token = generation

    const tick = async () => {
      if (token !== generation) return
      timer = null
      runningToken = token
      const finish = () => {
        if (runningToken === token) runningToken = null
      }
      let nextDelay: number | null = null
      try {
        nextDelay = await run()
        if (token !== generation) return finish()
        failures = 0
      } catch (error: unknown) {
        if (token !== generation) return finish()
        failures += 1
        options.onError?.(error)
        nextDelay = options.errorDelayMs ? options.errorDelayMs(failures) : null
      }
      if (token !== generation) return finish()
      finish()
      if (nextDelay === null) return
      timer = setTimeout(tick, nextDelay)
    }

    timer = setTimeout(tick, options.initialDelayMs ?? 0)
  }

  return { start, stop }
}
