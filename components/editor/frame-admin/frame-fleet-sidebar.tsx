'use client'

import { useMemo, useState } from 'react'
import {
  Clock3,
  Cpu,
  GitMerge,
  HardDrive,
  History,
  KeyRound,
  MemoryStick,
  MoreHorizontal,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import type { FleetFrameSummary } from '@/lib/console/telemetry-types'
import { cn } from '@/lib/utils'
import {
  CONNECTION_STATE,
  formatPercent,
  formatRelative,
  formatUptime,
  metricTone,
} from './format'
import { MetricBar } from './metric-bar'
import { Sparkline, type MetricHistory } from './sparkline'
import { StatusBadge } from './status-badge'
import type { FleetState } from './use-fleet'
import type { FrameAdminSubView } from './views'
import type { FrameDirectoryCounts } from '@/lib/frame-directory'

type FilterId = 'all' | 'online' | 'offline'

const FILTERS: { id: FilterId; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'online', label: 'Online' },
  { id: 'offline', label: 'Offline' },
]

function SidebarMetric({
  label,
  icon,
  pct,
  values,
}: {
  label: string
  icon: React.ReactNode
  pct: number | null
  values?: number[]
}) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-0.5 text-[10px] leading-none text-muted-foreground">
        {icon}
        <span>{label}</span>
      </div>
      <p className="mt-1 truncate text-[11px] font-medium leading-none tabular-nums text-foreground">
        {formatPercent(pct)}
      </p>
      {values && values.length >= 2 ? (
        <Sparkline values={values} label={label} className="mt-1 h-3 w-full text-primary/80" />
      ) : null}
      <MetricBar pct={pct} tone={metricTone(pct)} label={`${label} utilisation`} className="mt-1 h-0.5" />
    </div>
  )
}

function FrameCard({
  frame,
  selected,
  history,
  onSelect,
  local,
}: {
  frame: FleetFrameSummary
  selected: boolean
  history?: MetricHistory
  local?: boolean
  onSelect: (id: string) => void
}) {
  const connection = CONNECTION_STATE[frame.connectionState]
  const name = local ? 'This frame' : frame.name
  const summary = [
    selected ? 'Selected' : null,
    `${name} (${frame.id})`,
    connection.label,
    `CPU ${formatPercent(frame.cpuUsagePct)}`,
    `RAM ${formatPercent(frame.memoryUsagePct)}`,
    `Disk ${formatPercent(frame.storageUsagePct)}`,
    `Uptime ${formatUptime(frame.uptimeSeconds)}`,
    frame.lastSeenAt ? `Last seen ${formatRelative(frame.lastSeenAt)}` : 'Never reported',
  ]
    .filter(Boolean)
    .join(', ')
  return (
    <button
      type="button"
      onClick={() => onSelect(frame.id)}
      aria-label={summary}
      aria-current={selected ? 'true' : undefined}
      className={cn(
        'group relative w-full rounded-md border bg-card p-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring',
        selected
          ? 'border-primary bg-muted/60 ring-1 ring-primary/50'
          : 'border-border hover:border-primary/50 hover:bg-muted/30',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold leading-tight text-foreground">{name}</p>
          <p className="mt-0.5 truncate font-mono text-[11px] leading-tight text-muted-foreground">{frame.id}</p>
        </div>
        <StatusBadge tone={connection.tone} dot>
          {connection.label}
        </StatusBadge>
      </div>

      <div className="mt-2.5 grid grid-cols-4 gap-x-2">
        <SidebarMetric label="CPU" icon={<Cpu className="size-2.5" aria-hidden />} pct={frame.cpuUsagePct} values={history?.cpu} />
        <SidebarMetric label="RAM" icon={<MemoryStick className="size-2.5" aria-hidden />} pct={frame.memoryUsagePct} values={history?.memory} />
        <SidebarMetric label="Disk" icon={<HardDrive className="size-2.5" aria-hidden />} pct={frame.storageUsagePct} values={history?.storage} />
        <div className="min-w-0">
          <div className="flex items-center gap-0.5 text-[10px] leading-none text-muted-foreground">
            <Clock3 className="size-2.5" aria-hidden />
            <span>Uptime</span>
          </div>
          <p className="mt-1 truncate text-[11px] font-medium leading-none tabular-nums text-foreground">
            {formatUptime(frame.uptimeSeconds)}
          </p>
        </div>
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-border/70 pt-1.5 text-[10px] leading-none text-muted-foreground">
        <span className="truncate">
          {frame.lastSeenAt ? `Last seen ${formatRelative(frame.lastSeenAt)}` : 'Never reported'}
        </span>
        {frame.revision != null ? (
          <span className="shrink-0 font-mono tabular-nums">rev {frame.revision}</span>
        ) : null}
      </div>
      {selected ? <span className="sr-only">Selected frame</span> : null}
    </button>
  )
}

export function FrameFleetSidebar({
  state,
  selectedId,
  samples,
  onSelect,
  onOpenView,
  mode = 'console',
  directoryCounts,
  directoryError,
}: {
  state: FleetState
  selectedId: string | null
  samples: Record<string, MetricHistory>
  onSelect: (id: string) => void
  onOpenView?: (view: FrameAdminSubView) => void
  mode?: 'console' | 'local'
  directoryCounts?: FrameDirectoryCounts & { total: number }
  directoryError?: unknown
}) {
  const [filter, setFilter] = useState<FilterId>('all')
  const frames = useMemo(() => (state.status === 'loaded' ? state.frames : []), [state])
  const onlineCount = frames.filter((frame) => frame.connectionState === 'online').length
  const offlineCount = frames.length - onlineCount
  const counts: Record<FilterId, number> = { all: frames.length, online: onlineCount, offline: offlineCount }
  const visibleFrames = useMemo(() => {
    if (filter === 'all') return frames
    if (filter === 'online') return frames.filter((frame) => frame.connectionState === 'online')
    return frames.filter((frame) => frame.connectionState !== 'online')
  }, [frames, filter])

  return (
    <aside
      aria-label="Enrolled frames"
      className="flex w-full shrink-0 flex-col border-b border-border bg-sidebar lg:h-full lg:min-h-0 lg:w-72 lg:border-b-0 lg:border-r xl:w-80"
    >
      <div className="shrink-0 space-y-2.5 border-b border-border px-3 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-baseline gap-1.5">
            <h2 className="truncate text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              {mode === 'local' ? 'This frame' : 'Enrolled Frames'}
            </h2>
            {mode === 'console' ? (
              <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                {state.status === 'loaded' ? `(${state.frames.length})` : '(\u2014)'}
              </span>
            ) : null}
          </div>
          {mode === 'console' && onOpenView ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={(triggerProps) => (
                  <Button
                    {...triggerProps}
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Frame administration tools"
                    className="-mr-1.5 text-muted-foreground hover:text-foreground"
                  >
                    <MoreHorizontal className="size-4" aria-hidden />
                  </Button>
                )}
              />
              <DropdownMenuContent align="end" className="w-56">
                <div className="px-1.5 py-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                  Administration
                </div>
                <DropdownMenuItem onClick={() => onOpenView('frames')}>
                  <KeyRound className="size-3.5" aria-hidden />
                  Enrollment &amp; codes
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onOpenView('conflicts')}>
                  <GitMerge className="size-3.5" aria-hidden />
                  All conflicts
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onOpenView('audit')}>
                  <History className="size-3.5" aria-hidden />
                  Activity log
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <div className="px-1.5 py-1 text-[10px] leading-snug text-muted-foreground">
                  Enrollment codes, conflict review, and the audit trail.
                </div>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>

        {mode === 'console' ? (
          directoryError ? (
            <p role="alert" className="text-[10px] leading-snug text-destructive">Frame directory counts are unavailable.</p>
          ) : directoryCounts ? (
            <p role="status" aria-label="Frame directory counts" className="text-[10px] leading-snug text-muted-foreground">
              Directory {directoryCounts.total}: {directoryCounts.physical} physical · {directoryCounts.virtual} virtual · {directoryCounts.pending} pending · {directoryCounts.local} local
              {directoryCounts.needsAttention > 0 ? ` · ${directoryCounts.needsAttention} need attention` : ''}
            </p>
          ) : (
            <p role="status" className="text-[10px] leading-snug text-muted-foreground">Loading frame directory counts…</p>
          )
        ) : null}

        {mode === 'console' && state.status === 'loaded' ? (
          <>
            <div
              role="group"
              aria-label="Filter enrolled frames by connection"
              className="flex w-fit items-center gap-0.5 rounded-md border border-border bg-card p-0.5"
            >
              {FILTERS.map((item) => {
                const active = filter === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFilter(item.id)}
                    className={cn(
                      'inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring',
                      active ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {item.label}
                    <span className="text-[10px] tabular-nums text-muted-foreground">{counts[item.id]}</span>
                  </button>
                )
              })}
            </div>
            <p role="status" className="sr-only">
              Showing {visibleFrames.length} of {frames.length} enrolled frames
            </p>
          </>
        ) : null}
      </div>

      <div className="flex min-h-0 flex-1 flex-col lg:overflow-hidden">
        {state.status === 'loading' ? (
          <div role="status" aria-label="Loading enrolled frames" className="flex gap-2 overflow-hidden px-3 py-3 lg:flex-col">
            {[0, 1, 2].map((index) => (
              <Skeleton key={index} className="h-28 w-[15.5rem] shrink-0 rounded-md bg-muted lg:h-auto lg:w-full" />
            ))}
          </div>
        ) : state.status === 'unauthorized' ? (
          <p className="px-3 py-4 text-[11px] text-muted-foreground">
            You do not have permission to view enrolled frames.
          </p>
        ) : state.status === 'error' ? (
          <p className="px-3 py-4 text-[11px] text-muted-foreground">Enrolled frames are unavailable right now.</p>
        ) : frames.length === 0 ? (
          <p className="px-3 py-4 text-[11px] text-muted-foreground">
            {mode === 'local'
              ? 'This frame is not reporting yet.'
              : 'No enrolled frames yet. Use the administration tools to issue an enrollment code.'}
          </p>
        ) : visibleFrames.length === 0 ? (
          <div className="px-3 py-4">
            <p className="text-[11px] text-muted-foreground">
              No {filter === 'online' ? 'online' : 'offline'} frames right now.
            </p>
            <button
              type="button"
              onClick={() => setFilter('all')}
              className="mt-1.5 text-[11px] font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
            >
              Show all frames
            </button>
          </div>
        ) : (
          <ul className="flex gap-2 overflow-x-auto px-3 py-3 lg:min-h-0 lg:flex-1 lg:flex-col lg:overflow-x-hidden lg:overflow-y-auto lg:overscroll-contain">
            {visibleFrames.map((frame) => (
              <li key={frame.id} className="w-[15.5rem] shrink-0 lg:w-auto">
                <FrameCard
                  frame={frame}
                  selected={frame.id === selectedId}
                  history={samples[frame.id]}
                  onSelect={onSelect}
                  local={mode === 'local'}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  )
}
