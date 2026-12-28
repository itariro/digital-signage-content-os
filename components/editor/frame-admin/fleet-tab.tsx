'use client'

import { useEffect, useState } from 'react'
import { ArrowUpRight, Cpu, HardDrive, MemoryStick, Radio } from 'lucide-react'
import { Section } from '../controls'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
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
      return (
        <Badge className="border-emerald-500/30 bg-emerald-500/15 text-emerald-400" variant="outline">
          <Radio className="mr-1 h-3 w-3" />
          Online
        </Badge>
      )
    case 'stale':
      return (
        <Badge className="border-amber-500/30 bg-amber-500/15 text-amber-400" variant="outline">
          Stale
        </Badge>
      )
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
      return <Badge variant="outline" className="border-emerald-500/40 text-emerald-400">App OK</Badge>
    case 'degraded':
      return <Badge variant="outline" className="border-amber-500/40 text-amber-400">Degraded</Badge>
    case 'failed':
      return <Badge variant="destructive">App Failed</Badge>
    default:
      return <Badge variant="outline" className="text-muted-foreground">Unknown</Badge>
  }
}

function systemStatusBadge(status: SystemHealthStatus) {
  switch (status) {
    case 'healthy':
      return <Badge variant="outline" className="border-emerald-500/40 text-emerald-400">System OK</Badge>
    case 'warning':
      return <Badge variant="outline" className="border-amber-500/40 text-amber-400">Warning</Badge>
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

function MiniGauge({
  label,
  icon,
  pct,
}: {
  label: string
  icon: React.ReactNode
  pct: number | null
}) {
  if (pct == null) return null
  return (
    <div className="min-w-0 rounded-md border border-border/60 bg-muted/20 px-2.5 py-1.5">
      <div className="mb-1 flex items-center justify-between gap-1 text-[11px] text-muted-foreground tabular-nums">
        <span className="inline-flex items-center gap-1">
          {icon}
          {label}
        </span>
        <span className="font-mono font-medium text-foreground">{pct}%</span>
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
          setState({
            status: 'error',
            message: (isRecord(body) && typeof body.error === 'string' ? body.error : null) ?? `HTTP ${res.status}`,
          })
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
          <Skeleton key={i} className="h-28 w-full rounded-xl" />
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

  const onlineCount = state.frames.filter((f) => f.connectionState === 'online').length

  return (
    <Section
      title={`Enrolled frames (${state.frames.length})`}
      action={
        <Badge variant="secondary" className="font-mono text-[11px] tabular-nums">
          {onlineCount} online
        </Badge>
      }
    >
      <div className="flex flex-col gap-3">
        {state.frames.map((frame) => {
          const hasGauges =
            frame.cpuUsagePct != null ||
            frame.memoryUsagePct != null ||
            frame.storageUsagePct != null

          return (
            <Card key={frame.id} className="border-border/80 bg-card/70 transition-colors hover:border-border">
              <CardContent className="flex flex-col gap-3 p-4 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-foreground">{frame.name}</p>
                    <p className="truncate font-mono text-xs text-muted-foreground">{frame.id}</p>
                  </div>
                  <div className="shrink-0">{connectionStateBadge(frame.connectionState)}</div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {appStatusBadge(frame.appStatus)}
                  {systemStatusBadge(frame.systemStatus)}
                  {frame.updateAvailable && (
                    <Badge variant="outline" className="border-sky-500/40 bg-sky-500/10 text-sky-400">
                      Update → v{frame.latestVersion}
                    </Badge>
                  )}
                </div>

                {hasGauges && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <MiniGauge label="CPU" icon={<Cpu className="h-3 w-3" />} pct={frame.cpuUsagePct} />
                    <MiniGauge label="RAM" icon={<MemoryStick className="h-3 w-3" />} pct={frame.memoryUsagePct} />
                    <MiniGauge label="Disk" icon={<HardDrive className="h-3 w-3" />} pct={frame.storageUsagePct} />
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-2.5">
                  <div className="text-xs text-muted-foreground tabular-nums">
                    {frame.appVersion ? `v${frame.appVersion}` : '—'}
                    {frame.uptimeSeconds != null && ` · up ${formatUptime(frame.uptimeSeconds)}`}
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 gap-1 text-xs"
                    onClick={() => onSelectFrame(frame.id)}
                  >
                    Open Dashboard
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          )
        })}
      </div>
    </Section>
  )
}