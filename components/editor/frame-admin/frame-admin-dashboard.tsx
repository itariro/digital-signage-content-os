'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import useSWR from 'swr'
import { KeyRound, RefreshCw, Server } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { FleetFrameSummary } from '@/lib/console/telemetry-types'
import { DashboardTab } from './dashboard-tab'
import { FrameFleetSidebar } from './frame-fleet-sidebar'
import { appendSample, emptyMetricHistory, type MetricHistory } from './sparkline'
import { useFleetFrames } from './use-fleet'
import type { FrameAdminSubView } from './views'
import { fetchFrames, summarizeFrameDirectory, type Frame, type FrameDirectoryCounts } from '@/lib/frame-directory'

const EMPTY_FRAMES: FleetFrameSummary[] = []

function DashboardLoading() {
  return (
    <div className="flex flex-col gap-4 p-4 lg:p-5" role="status" aria-label="Loading frame dashboard">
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
  )
}

function FleetProblem({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="p-4 lg:p-5">
      <Alert variant="destructive" className="border-destructive/40 bg-destructive/10">
        <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span>{message}</span>
          {onRetry ? (
            <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={onRetry}>
              <RefreshCw className="mr-1.5 size-3.5" aria-hidden />
              Try again
            </Button>
          ) : null}
        </AlertDescription>
      </Alert>
    </div>
  )
}

function NoFrames({ onOpenView }: { onOpenView: (view: FrameAdminSubView) => void }) {
  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <div className="flex max-w-sm flex-col items-center gap-2 rounded-lg border border-border bg-card p-6 text-center">
        <Server className="size-6 text-muted-foreground" aria-hidden />
        <h2 className="text-sm font-semibold text-foreground">No enrolled frames yet</h2>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Issue a one-time enrollment code to register a frame with the console.
        </p>
        <Button
          type="button"
          size="sm"
          className="mt-1 h-8 text-xs"
          onClick={() => onOpenView('frames')}
        >
          <KeyRound className="mr-1.5 size-3.5" aria-hidden />
          Issue enrollment code
        </Button>
      </div>
    </div>
  )
}

export function FrameAdminDashboard({
  onOpenView,
  selectedId: selectedIdProp,
  onSelectFrame,
  mode = 'console',
}: {
  onOpenView?: (view: FrameAdminSubView) => void
  selectedId?: string | null
  onSelectFrame?: (id: string | null) => void
  mode?: 'console' | 'local'
}) {
  const { state, retry } = useFleetFrames(
    30_000,
    mode === 'local' ? '/api/admin/frame/fleet' : '/api/instances/fleet',
  )
  const {
    data: directoryFrames,
    error: directoryError,
  } = useSWR<Frame[]>(mode === 'console' ? '/api/frames' : null, fetchFrames, { refreshInterval: 30_000 })
  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(null)
  const [samples, setSamples] = useState<Record<string, MetricHistory>>({})
  const sampleStampsRef = useRef<Record<string, string>>({})
  const controlledSelection = selectedIdProp !== undefined && onSelectFrame !== undefined
  const selectedId = controlledSelection ? selectedIdProp : internalSelectedId
  const selectFrame = controlledSelection ? onSelectFrame : setInternalSelectedId

  const frames = useMemo(() => (state.status === 'loaded' ? state.frames : EMPTY_FRAMES), [state])
  const directoryCounts: (FrameDirectoryCounts & { total: number }) | undefined = directoryFrames
    ? { ...summarizeFrameDirectory(directoryFrames), total: directoryFrames.length }
    : undefined

  useEffect(() => {
    if (state.status !== 'loaded') return
    // /fleet returns the stored telemetry reading, so repeated polls keep
    // returning the same values. lastSeenAt advances only when the frame sends
    // a new report, so it marks when a reading is fresh enough to sample.
    const fresh = state.frames.filter((frame) => {
      const stamp = frame.lastSeenAt ?? 'never'
      return sampleStampsRef.current[frame.id] !== stamp
    })
    if (fresh.length === 0) return
    for (const frame of fresh) sampleStampsRef.current[frame.id] = frame.lastSeenAt ?? 'never'
    setSamples((prev) => {
      let changed = false
      const next = { ...prev }
      for (const frame of fresh) {
        const current = prev[frame.id] ?? emptyMetricHistory()
        const updated = appendSample(current, {
          cpu: frame.cpuUsagePct,
          memory: frame.memoryUsagePct,
          storage: frame.storageUsagePct,
        })
        if (updated !== current) {
          next[frame.id] = updated
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [state])

  useEffect(() => {
    // Wait for fleet data before deciding: a restored selection must survive the
    // loading render after returning from another admin view.
    if (state.status !== 'loaded') return
    if (selectedId && state.frames.some((frame) => frame.id === selectedId)) return
    // Keep an explicit controlled selection even when it is not an enrolled
    // device. Falling back to another id here would show one frame's controls
    // under a different frame's label.
    if (controlledSelection && selectedId) return
    if (state.frames.length === 0) {
      if (selectedId !== null) selectFrame(null)
      return
    }
    const preferred = state.frames.find((frame) => frame.connectionState === 'online') ?? state.frames[0]
    selectFrame(preferred.id)
  }, [state, selectedId, selectFrame, controlledSelection])

  return (
    <div className="flex h-full min-h-0 flex-col bg-background text-foreground lg:flex-row">
      <FrameFleetSidebar
        state={state}
        selectedId={selectedId}
        samples={samples}
        directoryCounts={directoryCounts}
        directoryError={directoryError}
        onSelect={(id) => selectFrame(id)}
        onOpenView={onOpenView}
        mode={mode}
      />
      <div className="min-h-0 flex-1 bg-background lg:overflow-y-auto lg:overscroll-contain">
        {state.status === 'loading' ? (
          <DashboardLoading />
        ) : state.status === 'unauthorized' ? (
          <FleetProblem message="You do not have permission to manage frames." />
        ) : state.status === 'error' ? (
          <FleetProblem message={state.message} onRetry={retry} />
        ) : frames.length === 0 ? (
          mode === 'local' ? (
            <FleetProblem message="This frame is not reporting yet." onRetry={retry} />
          ) : (
            <NoFrames onOpenView={(view) => onOpenView?.(view)} />
          )
        ) : selectedId ? (
          <DashboardTab
            key={selectedId}
            instanceId={selectedId}
            mode={mode}
            onResolveConflicts={mode === 'local' ? undefined : onOpenView ? () => onOpenView('conflicts') : undefined}
          />
        ) : (
          <DashboardLoading />
        )}
      </div>
    </div>
  )
}
