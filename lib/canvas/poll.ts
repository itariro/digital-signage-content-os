import { runSyncCycle, type SyncConfig } from '@/lib/sync/client'
import type { CanvasState } from '@/lib/types'
import { createSerialTimer } from './serial-timer'
import { getCanvasState } from './state-store'

export type CanvasPollEnv = {
  [key: string]: string | undefined
  CANVAS_POLL_ACTIVE_SECONDS?: string
  CANVAS_POLL_IDLE_SECONDS?: string
  SYNC_INTERVAL_MINUTES?: string
}

export type CanvasPollOptions = {
  env?: CanvasPollEnv
  random?: () => number
  isActive?: () => boolean | Promise<boolean>
  run?: (config: SyncConfig) => Promise<unknown>
}

const ACTIVE_MS = 5000
const IDLE_MS = 30_000
const BACKOFF_MS = [30_000, 60_000] as const
const JITTER = 0.1

function overrideSeconds(env: CanvasPollEnv, key: 'CANVAS_POLL_ACTIVE_SECONDS' | 'CANVAS_POLL_IDLE_SECONDS'): number | null {
  const raw = env[key]
  if (raw === undefined || raw === '') return null
  const value = Number(raw)
  return Number.isFinite(value) && value >= 0 ? value : null
}

function regularSyncMs(env: CanvasPollEnv): number {
  const raw = env.SYNC_INTERVAL_MINUTES
  const minutes = raw === undefined || raw === '' ? 15 : Number(raw)
  return (Number.isFinite(minutes) && minutes > 0 ? minutes : 15) * 60_000
}

function withJitter(ms: number, random: () => number): number {
  const factor = 1 + (random() * 2 - 1) * JITTER
  return Math.max(1, Math.round(ms * factor))
}

/** Pure delay calculation; `random` is injected so the jitter is testable. */
export function pollDelayMs(
  active: boolean,
  env: CanvasPollEnv = process.env,
  random: () => number = Math.random,
): number {
  const key = active ? 'CANVAS_POLL_ACTIVE_SECONDS' : 'CANVAS_POLL_IDLE_SECONDS'
  const override = overrideSeconds(env, key)
  if (override === 0) return withJitter(regularSyncMs(env), random)
  if (override !== null) return withJitter(override * 1000, random)
  return withJitter(active ? ACTIVE_MS : IDLE_MS, random)
}

function backoffMs(failures: number, random: () => number): number {
  return withJitter(BACKOFF_MS[Math.min(failures, BACKOFF_MS.length) - 1], random)
}

export function canvasStateNeedsActivePoll(state: CanvasState | null | undefined): boolean {
  return Boolean(state && (state.active || state.pending || state.identify))
}

async function stateIsActive(instanceId: string): Promise<boolean> {
  try {
    const row = await getCanvasState(instanceId)
    return canvasStateNeedsActivePoll(row?.data)
  } catch {
    return false
  }
}

const pollTimer = createSerialTimer()

export function startCanvasPoll(config: SyncConfig, options: CanvasPollOptions = {}): void {
  const env = options.env ?? process.env
  const random = options.random ?? Math.random
  const isActive = options.isActive ?? (() => stateIsActive(config.instanceId))
  const run = options.run ?? runSyncCycle

  pollTimer.start(async () => {
    await run(config)
    const active = await isActive()
    return pollDelayMs(active, env, random)
  }, {
    onError: (error) => console.error('canvas poll failed:', error),
    errorDelayMs: (failures) => backoffMs(failures, random),
  })
}

export function stopCanvasPoll(): void {
  pollTimer.stop()
}
