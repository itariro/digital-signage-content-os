'use client'

import { useEffect, useState } from 'react'
import useSWR from 'swr'
import type { CanvasClock } from '@/lib/canvas/clock'
import { SYSTEM_CLOCK } from '@/lib/canvas/clock'
import { canvasRenderModel, nextCanvasDeadlineMs } from '@/lib/canvas/render-model'
import { scheduleCanvasDeadline } from '@/lib/canvas/stage'
import { useCanvasClock } from '@/components/frame/canvas/use-canvas-clock'
import { OPERATOR_REQUEST_HEADER } from '@/lib/operator-request'
import type { CanvasState } from '@/lib/types'

export type CanvasSnapshot = {
  revision: number
  state: CanvasState | null
  clock: CanvasClock
  frameNow?: number
  timezone?: string
  requestedAt?: number
  receivedAt?: number
  frame?: { id?: string; screenWidthMm?: number | null; screenHeightMm?: number | null } | null
  frames?: { id: string; screenWidthMm?: number | null; screenHeightMm?: number | null }[] | null
}

const fetcher = async (url: string): Promise<CanvasSnapshot> => {
  const requestedAt = Date.now()
  const response = await fetch(url, {
    cache: 'no-store',
    headers: { 'Cache-Control': 'no-cache', [OPERATOR_REQUEST_HEADER]: '1' },
  })
  if (!response.ok) throw new Error('Request failed')
  const receivedAt = Date.now()
  const data = await response.json() as CanvasSnapshot
  return { ...data, requestedAt, receivedAt }
}

export function useCanvasOutput(frameId: string, enabled = true) {
  const { data, error, isLoading } = useSWR<CanvasSnapshot>(
    enabled ? `/api/canvas/state?frame=${encodeURIComponent(frameId)}` : null,
    fetcher,
    {
      refreshInterval: 5_000,
      dedupingInterval: 1_000,
      revalidateOnFocus: false,
    },
  )
  const frameClock = data?.frameNow !== undefined && data.receivedAt !== undefined
    ? {
        frameTimeMs: data.frameNow,
        receivedAtMs: data.receivedAt,
        ...(data.requestedAt !== undefined ? { requestedAtMs: data.requestedAt } : {}),
      }
    : null
  const syncedClock = useCanvasClock(data?.clock ?? SYSTEM_CLOCK, frameClock)
  const syncedNow = syncedClock.now
  const frames = data?.frames?.length
    ? data.frames
    : data?.frame
      ? [{ id: frameId, screenWidthMm: data.frame.screenWidthMm ?? null, screenHeightMm: data.frame.screenHeightMm ?? null }]
      : [{ id: frameId, screenWidthMm: null, screenHeightMm: null }]
  const model = data ? canvasRenderModel(data.state, syncedNow(), 0, frames) : null
  const nextDeadline = nextCanvasDeadlineMs(data?.state ?? null, syncedNow())
  const [, bumpDeadline] = useState(0)

  useEffect(() => {
    if (nextDeadline === null) return
    return scheduleCanvasDeadline({
      deadline: nextDeadline,
      syncedNow,
      setTimer: (callback, delay) => window.setTimeout(callback, delay),
      clearTimer: (handle) => window.clearTimeout(handle),
      onDue: () => bumpDeadline((value) => value + 1),
    })
  }, [nextDeadline, syncedNow])

  return {
    snapshot: data ?? null,
    model,
    clock: data?.clock ?? SYSTEM_CLOCK,
    syncedNow,
    frameId,
    revision: data?.revision ?? null,
    loading: enabled && (isLoading || (!data && !error)),
    error: error instanceof Error ? error.message : error ? 'Request failed' : null,
  }
}
