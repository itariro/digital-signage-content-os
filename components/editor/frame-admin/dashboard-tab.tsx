'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Info } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  computeUsagePct,
  type InstanceAction,
  type InstanceDashboardData,
} from '@/lib/console/telemetry-types'
import { ACTION_LABELS, isCommandActive, type DispatchState } from './format'
import { FrameCommandToolbar } from './frame-command-toolbar'
import { FrameDashboardHeader } from './frame-dashboard-header'
import { HardwareMetrics } from './hardware-metrics'
import { RecentCommands } from './recent-commands'
import { appendSample, emptyMetricHistory, type MetricHistory } from './sparkline'
import { SystemOverview, SyncIssueBanner } from './system-overview'
import { TechnicalMetadata } from './technical-metadata'

type DashboardState =
  | { status: 'loading' }
  | { status: 'unauthorized' }
  | { status: 'error'; message: string }
  | { status: 'loaded'; data: InstanceDashboardData }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isDashboardData(value: unknown): value is InstanceDashboardData {
  if (!isRecord(value)) return false
  const { instance, recentCommands, openConflictsCount } = value
  if (!isRecord(instance) || typeof instance.id !== 'string' || typeof instance.connectionState !== 'string') {
    return false
  }
  if (!Array.isArray(recentCommands)) return false
  if (typeof openConflictsCount !== 'number' || !Number.isFinite(openConflictsCount)) return false
  if (!('frame' in value) || !(value.frame === null || isRecord(value.frame))) return false
  if (!('telemetry' in value) || !(value.telemetry === null || isRecord(value.telemetry))) return false
  if (!('canvas' in value) || !(value.canvas === null || isRecord(value.canvas))) return false
  return recentCommands.every(
    (command) =>
      isRecord(command) &&
      typeof command.id === 'string' &&
      typeof command.action === 'string' &&
      typeof command.status === 'string',
  )
}

export function dashboardPollDelayMs(hasActiveCommands: boolean): number {
  return hasActiveCommands ? 5_000 : 15_000
}

export function DashboardTab({
  instanceId,
  onBack,
  onResolveConflicts,
  mode = 'console',
}: {
  instanceId: string
  onBack?: () => void
  onResolveConflicts?: () => void
  mode?: 'console' | 'local'
}) {
  const local = mode === 'local'
  const statusUrl = local ? '/api/admin/frame/status' : `/api/instances/${instanceId}/status`
  const actionsUrl = local ? '/api/admin/frame/actions' : `/api/instances/${instanceId}/actions`
  const cancelUrl = useCallback(
    (commandId: string) => local
      ? `/api/admin/frame/actions/${encodeURIComponent(commandId)}/cancel`
      : `/api/instances/${instanceId}/actions/${encodeURIComponent(commandId)}/cancel`,
    [local, instanceId],
  )
  const [state, setState] = useState<DashboardState>({ status: 'loading' })
  const [history, setHistory] = useState<MetricHistory>(emptyMetricHistory)
  const [dispatch, setDispatch] = useState<DispatchState>({})
  const [cmdError, setCmdError] = useState<string | null>(null)
  const [cancellingId, setCancellingId] = useState<string | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pollNowRef = useRef<() => void>(() => {})
  const lastTelemetryStampRef = useRef<string | null>(null)

  useEffect(() => {
    setHistory(emptyMetricHistory())
    lastTelemetryStampRef.current = null
  }, [instanceId])

  const hasActiveCmds = useCallback(
    (data: InstanceDashboardData) => data.recentCommands.some((command) => isCommandActive(command.status)),
    [],
  )

  const load = useCallback(
    async (signal: AbortSignal) => {
      try {
        const res = await fetch(statusUrl, {
          signal,
          cache: 'no-store',
          credentials: 'same-origin',
        })
        if (res.status === 401 || res.status === 403) {
          setState({ status: 'unauthorized' })
          return undefined
        }
        if (!res.ok) {
          const body = await res.json().catch(() => ({}))
          setState({
            status: 'error',
            message: (isRecord(body) && typeof body.error === 'string' ? body.error : null) ?? `Request error (${res.status}).`,
          })
          return undefined
        }
        const body: unknown = await res.json()
        if (!isDashboardData(body)) {
          setState({ status: 'error', message: 'Request error: the server returned an unexpected status response.' })
          return undefined
        }
        setState({ status: 'loaded', data: body })
        const telemetry = body.telemetry
        if (telemetry) {
          // Hardware readings only change with a frame report; updatedAt also
          // moves when a command mirrors metadata, which is not a new reading.
          const stamp = telemetry.reportedAt
          if (lastTelemetryStampRef.current !== stamp) {
            lastTelemetryStampRef.current = stamp
            setHistory((prev) =>
              appendSample(prev, {
                cpu: telemetry.cpuUsagePct ?? null,
                memory: computeUsagePct(telemetry.memoryUsedBytes, telemetry.memoryTotalBytes),
                storage: computeUsagePct(telemetry.storageUsedBytes, telemetry.storageTotalBytes),
              }),
            )
          }
        }
        return body
      } catch (err) {
        if ((err as Error).name === 'AbortError') return undefined
        setState({ status: 'error', message: 'Request error: could not reach the frame status endpoint.' })
        return undefined
      }
    },
    [statusUrl],
  )

  useEffect(() => {
    const controller = new AbortController()
    let cancelled = false

    const clearTimer = () => {
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = null
    }

    const schedule = (delayMs: number) => {
      if (cancelled || controller.signal.aborted) return
      clearTimer()
      timerRef.current = setTimeout(() => void tick(), delayMs)
    }

    async function tick() {
      if (cancelled) return
      const data = await load(controller.signal)
      if (cancelled || controller.signal.aborted) return
      schedule(dashboardPollDelayMs(Boolean(data && hasActiveCmds(data))))
    }

    pollNowRef.current = () => {
      clearTimer()
      void tick()
    }
    setState({ status: 'loading' })
    void tick()

    return () => {
      cancelled = true
      controller.abort()
      clearTimer()
      pollNowRef.current = () => {}
    }
  }, [load, hasActiveCmds])

  const dispatchAction = useCallback(
    async (action: InstanceAction, payload?: Record<string, unknown>) => {
      setCmdError(null)
      setDispatch((current) => ({ ...current, [action]: 'sending' }))
      try {
        const res = await fetch(actionsUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ action, payload }),
        })
        if (!res.ok) {
          const body = await res.json().catch(() => ({}))
          const message = (isRecord(body) && typeof body.error === 'string' ? body.error : null) ?? `Request error (${res.status}).`
          setCmdError(message)
          setDispatch((current) => ({ ...current, [action]: 'error' }))
          toast.error(`${ACTION_LABELS[action]} could not be queued`, { description: message })
          return
        }
        setDispatch((current) => ({ ...current, [action]: 'done' }))
        if (local) {
          toast.success(`${ACTION_LABELS[action]} started on this frame`, {
            description: 'It runs locally in this management UI.',
          })
        } else {
          toast.success(`${ACTION_LABELS[action]} queued`, {
            description: 'The frame will run it on its next command pickup.',
          })
        }
        pollNowRef.current()
      } catch {
        setCmdError('Request error: could not reach the command endpoint.')
        setDispatch((current) => ({ ...current, [action]: 'error' }))
        toast.error(`${ACTION_LABELS[action]} could not be queued`, { description: 'Network error.' })
      }
    },
    [actionsUrl, local],
  )

  const cancelCommand = useCallback(
    async (commandId: string) => {
      setCancellingId(commandId)
      try {
        const res = await fetch(cancelUrl(commandId), { method: 'POST', credentials: 'same-origin' })
        if (res.status === 401 || res.status === 403) {
          setState({ status: 'unauthorized' })
          return
        }
        if (!res.ok) {
          const body = await res.json().catch(() => ({}))
          const message = (isRecord(body) && typeof body.error === 'string' ? body.error : null) ?? `Request error (${res.status}).`
          toast.error('Could not cancel command', { description: message })
        } else {
          toast.success('Command cancelled')
        }
        pollNowRef.current()
      } catch {
        toast.error('Could not cancel command', { description: 'Network error.' })
      } finally {
        setCancellingId(null)
      }
    },
    [cancelUrl],
  )

  const backControl = onBack ? (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="h-8 gap-1 px-2 text-xs"
      onClick={onBack}
    >
      <ArrowLeft className="size-3.5" aria-hidden />
      Back
    </Button>
  ) : null

  if (state.status === 'loading') {
    return (
      <div className="@container min-h-full" role="status" aria-label="Loading frame dashboard">
        <div className="flex flex-col gap-4 p-4 lg:p-5">
          {backControl}
          <div className="space-y-2">
            <Skeleton className="h-5 w-48 bg-muted" />
            <Skeleton className="h-3 w-64 bg-muted" />
          </div>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2.5">
            {[0, 1, 2, 3, 4].map((index) => (
              <Skeleton key={index} className="h-20 rounded-lg bg-muted" />
            ))}
          </div>
          <Skeleton className="h-28 w-full rounded-lg bg-muted" />
          <Skeleton className="h-36 w-full rounded-lg bg-muted" />
        </div>
      </div>
    )
  }

  if (state.status === 'unauthorized') {
    return (
      <div className="flex flex-col gap-3 p-4 lg:p-5">
        {backControl}
        <Alert variant="destructive" className="border-destructive/40 bg-destructive/10">
          <AlertDescription>You do not have permission to view this frame.</AlertDescription>
        </Alert>
      </div>
    )
  }

  if (state.status === 'error') {
    return (
      <div className="flex flex-col gap-3 p-4 lg:p-5">
        {backControl}
        <Alert variant="destructive" className="border-destructive/40 bg-destructive/10">
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      </div>
    )
  }

  const { data } = state
  const { instance, frame, telemetry, recentCommands } = data
  // The server's open conflict rows are authoritative; the last synced
  // syncConflictCount can lag behind after conflicts are resolved.
  const conflictCount = data.openConflictsCount ?? 0
  const activeActions = new Set<InstanceAction>(
    recentCommands.filter((command) => isCommandActive(command.status)).map((command) => command.action),
  )

  return (
    <div className="@container min-h-full">
      <div className="flex flex-col gap-4 p-4 lg:p-5">
        <FrameDashboardHeader
          instance={instance}
          frame={frame}
          telemetry={telemetry}
          backControl={backControl}
          mode={mode}
        />

        {cmdError ? (
          <Alert variant="destructive" className="border-destructive/40 bg-destructive/10">
            <AlertDescription>{cmdError}</AlertDescription>
          </Alert>
        ) : null}

        <SyncIssueBanner
          telemetry={telemetry}
          conflictCount={conflictCount}
          onResolveConflicts={local ? undefined : onResolveConflicts}
          onClearErrors={() => void dispatchAction('clear_sync_errors')}
          clearingErrors={dispatch.clear_sync_errors === 'sending' || activeActions.has('clear_sync_errors')}
        />

        {!telemetry ? (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground"
          >
            <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <p>No telemetry received yet. The frame will report on its next sync cycle.</p>
          </div>
        ) : null}

        <SystemOverview telemetry={telemetry} conflictCount={conflictCount} />

        <HardwareMetrics telemetry={telemetry} history={history} />

        <FrameCommandToolbar
          dispatch={dispatch}
          activeActions={activeActions}
          updateAvailable={Boolean(telemetry?.updateAvailable)}
          onDispatch={(action, payload) => void dispatchAction(action, payload)}
        />

        <div className="grid gap-3 @4xl:grid-cols-[minmax(0,1fr)_minmax(300px,360px)]">
          <RecentCommands
            commands={recentCommands}
            onCancel={(commandId) => void cancelCommand(commandId)}
            cancellingId={cancellingId}
          />
          <TechnicalMetadata data={data} />
        </div>
      </div>
    </div>
  )
}
