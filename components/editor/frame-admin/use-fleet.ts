'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { FleetFrameSummary } from '@/lib/console/telemetry-types'

export type FleetState =
  | { status: 'loading' }
  | { status: 'unauthorized' }
  | { status: 'error'; message: string }
  | { status: 'loaded'; frames: FleetFrameSummary[] }

const CONNECTION_STATES = ['online', 'stale', 'offline', 'never_seen']
const APP_STATUSES = ['healthy', 'degraded', 'failed', 'unknown']
const SYSTEM_STATUSES = ['healthy', 'warning', 'critical', 'unknown']

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

function isNullableNumber(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value))
}

function isFleetFrame(value: unknown): value is FleetFrameSummary {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.connectionState === 'string' &&
    CONNECTION_STATES.includes(value.connectionState) &&
    isNullableString(value.lastSeenAt) &&
    isNullableString(value.createdAt) &&
    isNullableNumber(value.revision) &&
    isNullableNumber(value.resolutionWidth) &&
    isNullableNumber(value.resolutionHeight) &&
    typeof value.appStatus === 'string' &&
    APP_STATUSES.includes(value.appStatus) &&
    typeof value.systemStatus === 'string' &&
    SYSTEM_STATUSES.includes(value.systemStatus) &&
    isNullableString(value.appVersion) &&
    typeof value.updateAvailable === 'boolean' &&
    isNullableString(value.latestVersion) &&
    isNullableNumber(value.uptimeSeconds) &&
    isNullableNumber(value.cpuUsagePct) &&
    isNullableNumber(value.memoryUsagePct) &&
    isNullableNumber(value.storageUsagePct)
  )
}

export function isFleetList(value: unknown): value is { frames: FleetFrameSummary[] } {
  return isRecord(value) && Array.isArray(value.frames) && value.frames.every(isFleetFrame)
}

export function useFleetFrames(pollMs = 30_000, endpoint = '/api/instances/fleet') {
  const [state, setState] = useState<FleetState>({ status: 'loading' })
  const abortRef = useRef<AbortController | null>(null)

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const init: RequestInit = { cache: 'no-store', credentials: 'same-origin', signal }
      const res = endpoint === '/api/instances/fleet'
        ? await fetch('/api/instances/fleet', init)
        : await fetch(endpoint, init)
      if (res.status === 401 || res.status === 403) {
        setState({ status: 'unauthorized' })
        return
      }
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        setState({
          status: 'error',
          message: (isRecord(body) && typeof body.error === 'string' ? body.error : null) ?? `Request error (${res.status}).`,
        })
        return
      }
      const body: unknown = await res.json()
      if (!isFleetList(body)) {
        setState({ status: 'error', message: 'Request error: the server returned an unexpected fleet response.' })
        return
      }
      setState({ status: 'loaded', frames: body.frames })
    } catch (err) {
      if ((err as Error).name === 'AbortError') return
      setState({ status: 'error', message: 'Request error: could not load enrolled frames.' })
    }
  }, [endpoint])

  useEffect(() => {
    const controller = new AbortController()
    abortRef.current = controller
    void load(controller.signal)
    const interval = setInterval(() => void load(controller.signal), pollMs)
    return () => {
      controller.abort()
      clearInterval(interval)
      if (abortRef.current === controller) abortRef.current = null
    }
  }, [load, pollMs, endpoint])

  const retry = useCallback(() => {
    setState({ status: 'loading' })
    const controller = new AbortController()
    abortRef.current = controller
    void load(controller.signal)
  }, [load])

  return { state, retry }
}
