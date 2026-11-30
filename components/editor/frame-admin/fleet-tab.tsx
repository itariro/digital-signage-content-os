'use client'

import { useEffect, useState } from 'react'
import { Section } from '../controls'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import type {
  AppHealthStatus,
  FleetFrameSummary,
  InstanceConnectionState,
  SystemHealthStatus,
} from '@/lib/console/telemetry-types'

type FleetState =
  | { status: 'loading' }
  | { status: 'unauthorized' }
  | { status: 'error'; message: string }
  | { status: 'loaded'; frames: FleetFrameSummary[] }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFleetSummary(value: unknown): value is FleetFrameSummary {
  if (!isRecord(value)) return false
  return typeof value.id === 'string' && typeof value.name === 'string'
}

function isFleetList(value: unknown): value is { frames: FleetFrameSummary[] } {
  return (
    isRecord(value) &&
    Array.isArray(value.frames) &&
    value.frames.every(isFleetSummary)
  )
}

function connectionStateBadge(state: InstanceConnectionState) {
  switch (state) {
    case 'online':
      return <Badge variant="default" className="bg-green-500 text-white">Online</Badge>
    case 'stale':
      return <Badge variant="secondary" className="bg-amber-400 text-white">Stale</Badge>
    case 'offline':
      return <Badge variant="destructive">Offline</Badge>
    case 'never_seen':
    default:
      return <Badge variant="outline" className="text-muted-foreground">Never seen</Badge>
  }
}

function appStatusBadge(status: AppHealthStatus) {
  switch (status) {
    case 'healthy':
      return <Badge variant="outline" className="border-green-500 text-green-600">App OK</Badge>
    case 'degraded':
      return <Badge variant="outline" className="border-amber-400 text-amber-600">Degraded</Badge>
    case 'failed':
      return <Badge variant="destructive">App Failed</Badge>
    default:
      return <Badge variant="outline" className="text-muted-foreground">Unknown</Badge>
  }
}

function systemStatusBadge(status: SystemHealthStatus) {
  switch (status) {
    case 'healthy':
      return <Badge variant="outline" className="border-green-500 text-green-600">System OK</Badge>
    case 'warning':
      return <Badge variant="outline" className="border-amber-400 text-amber-600">Warning</Badge>
    case 'critical':
      return <Badge variant="destructive">Critical</Badge>
    default:
      return <Badge variant="outline" className="text-muted-foreground">Unknown</Badge>
  }
}

function formatUptime(seconds: number | null): string {
  if (seconds == null) return '—'
  const d = Math.floor(seconds / 86400)
  const h = Math.floor((seconds % 86400) / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  if (d > 0) return `${d}d ${h}h`
  if (h > 0) return `${h}h ${m}m`
  return `${m}m`
}

function MiniGauge({ label, pct }: { label: string; pct: number | null }) {
  if (pct == null) return null
  return (
    <div className="min-w-0">
      <div className="mb-0.5 flex items-center justify-between gap-1 text-xs text-muted-foreground">
        <span>{label}</span>
        <span>{pct}%</span>
      </div>
      <Progress value={pct} className="h-1" />
    </div>
  )
}

type FleetTabProps = {
  onSelectFrame: (instanceId: string) => void
}

export function FleetTab({ onSelectFrame }: FleetTabProps) {
  const [state, setState] = useState<FleetState>({ status: 'loading' })

  useEffect(() => {
    const controller = new AbortController()
    let interval: ReturnType<typeof setInterval> | null = null

    async function load() {
      try {
        const res = await fetch('/api/instances/fleet', { signal: controller.signal })
        if (res.status === 401 || res.status === 403) {
          setState({ status: 'unauthorized' })
          return
        }
        if (!res.ok) {
          const body = await res.json().catch(() => ({}))
          setState({ status: 'error', message: (isRecord(body) && typeof body.error === 'string' ? body.error : null) ?? `HTTP ${res.status}` })
          return
        }
        const body = await res.json()
        if (!isFleetList(body)) {
          setState({ status: 'error', message: 'Unexpected response from server' })
          return
        }
        setState({ status: 'loaded', frames: body.frames })
      } catch (err) {
        if ((err as Error).name === 'AbortError') return
        setState({ status: 'error', message: (err as Error).message ?? 'Network error' })
      }
    }

    load()
    interval = setInterval(load, 30_000)

    return () => {
      controller.abort()
      if (interval) clearInterval(interval)
    }
  }, [])

  if (state.status === 'loading') {
    return (
      <div className="flex flex-col gap-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-24 w-full rounded-lg" />
        ))}
      </div>
    )
  }

  if (state.status === 'unauthorized') {
    return (
      <Alert variant="destructive">
        <AlertDescription>You do not have permission to view enrolled frames.</AlertDescription>
      </Alert>
    )
  }

  if (state.status === 'error') {
    return (
      <Alert variant="destructive">
        <AlertDescription>{state.message}</AlertDescription>
      </Alert>
    )
  }

  if (state.frames.length === 0) {
    return (
      <Empty>
        <EmptyDescription>No enrolled frames yet. Enroll a frame from the Frames tab.</EmptyDescription>
      </Empty>
    )
  }

  return (
    <Section title="Enrolled frames">
      <div className="flex flex-col gap-2">
        {state.frames.map((frame) => (
          <div
            key={frame.id}
            className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3 text-sm"
          >
            {/* Header row */}
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-medium text-foreground">{frame.name}</p>
                <p className="truncate font-mono text-xs text-muted-foreground">{frame.id}</p>
              </div>
              <div className="shrink-0">
                {connectionStateBadge(frame.connectionState)}
              </div>
            </div>

            {/* Status badges */}
            <div className="flex flex-wrap gap-1">
              {appStatusBadge(frame.appStatus)}
              {systemStatusBadge(frame.systemStatus)}
              {frame.updateAvailable && (
                <Badge variant="outline" className="border-blue-400 text-blue-600">
                  Update → v{frame.latestVersion}
                </Badge>
              )}
            </div>

            {/* Mini gauges */}
            {(frame.cpuUsagePct != null || frame.memoryUsagePct != null || frame.storageUsagePct != null) && (
              <div className="flex flex-col gap-1">
                <MiniGauge label="CPU" pct={frame.cpuUsagePct} />
                <MiniGauge label="RAM" pct={frame.memoryUsagePct} />
                <MiniGauge label="Disk" pct={frame.storageUsagePct} />
              </div>
            )}

            {/* Footer row */}
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs text-muted-foreground">
                {frame.appVersion ? `v${frame.appVersion}` : '—'}
                {frame.uptimeSeconds != null && ` · up ${formatUptime(frame.uptimeSeconds)}`}
              </div>
              <Button
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                onClick={() => onSelectFrame(frame.id)}
              >
                Open Dashboard
              </Button>
            </div>
          </div>
        ))}
      </div>
    </Section>
  )
}
