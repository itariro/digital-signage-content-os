'use client'

import {
  Activity,
  AlertTriangle,
  Clock3,
  HeartPulse,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import type { InstanceDashboardData } from '@/lib/console/telemetry-types'
import {
  appHealthStatus,
  formatRelative,
  formatShortDateTime,
  formatUptime,
  systemHealthStatus,
} from './format'
import { StatusBadge } from './status-badge'

type Telemetry = InstanceDashboardData['telemetry']

function OverviewCard({
  label,
  icon,
  children,
}: {
  label: string
  icon: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <article className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-border bg-card px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider leading-none text-muted-foreground">
        {icon}
        <span>{label}</span>
      </div>
      {children}
    </article>
  )
}

function appHealthDetail(telemetry: Telemetry): string {
  if (!telemetry) return 'No telemetry'
  const checks = telemetry.details?.healthChecks
  if (checks && checks.length > 0) {
    const failing = checks.filter((check) => !check.ok)
    if (failing.length > 0) {
      return `${failing.length} of ${checks.length} checks failing: ${failing.map((check) => check.name).join(', ')}`
    }
    return `All ${checks.length} checks passing`
  }
  switch (telemetry.appStatus) {
    case 'healthy':
      return 'All services active'
    case 'degraded':
      return 'Some services degraded'
    case 'failed':
      return 'Service checks failed'
    default:
      return 'No health checks reported'
  }
}

function bootedAt(telemetry: Telemetry): string | null {
  if (!telemetry || telemetry.uptimeSeconds == null) return null
  const reported = Date.parse(telemetry.reportedAt)
  if (!Number.isFinite(reported)) return null
  return formatShortDateTime(reported - telemetry.uptimeSeconds * 1000)
}

export function SyncIssueBanner({
  telemetry,
  conflictCount,
  onResolveConflicts,
  onClearErrors,
  clearingErrors = false,
}: {
  telemetry: Telemetry
  conflictCount: number
  onResolveConflicts?: () => void
  onClearErrors?: () => void
  clearingErrors?: boolean
}) {
  const hasConflicts = conflictCount > 0 || telemetry?.syncStatus === 'conflicts'
  const syncError = telemetry?.syncError ?? null
  if (!hasConflicts && !syncError) return null

  const lastSync = telemetry?.lastSyncAt
    ? `Last sync ${formatRelative(telemetry.lastSyncAt)}`
    : 'No successful sync recorded'

  if (hasConflicts) {
    const countText =
      conflictCount > 0 ? `${conflictCount} sync conflict${conflictCount === 1 ? '' : 's'} detected` : 'Sync conflicts detected'
    const statusSuffix = telemetry?.syncStatus ? ` (${telemetry.syncStatus})` : ''
    return (
      <div
        role="alert"
        className="flex flex-col gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex min-w-0 items-start gap-2">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
          <div className="min-w-0">
            <p className="font-semibold text-foreground">{countText}</p>
            <p className="mt-0.5 text-muted-foreground">
              {lastSync}
              {statusSuffix}
              {telemetry?.syncError
                ? ` — ${telemetry.syncError}`
                : ' — remote changes could not be merged automatically.'}
            </p>
          </div>
        </div>
        {onResolveConflicts ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 shrink-0 text-xs"
            onClick={onResolveConflicts}
          >
            Resolve Conflicts
          </Button>
        ) : null}
      </div>
    )
  }

  return (
    <div
      role="alert"
      className="flex flex-col gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3.5 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex min-w-0 items-start gap-2">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
        <div className="min-w-0">
          <p className="font-semibold text-foreground">Sync issue detected</p>
          <p className="mt-0.5 break-words text-muted-foreground">
            {lastSync} — {syncError}
          </p>
        </div>
      </div>
      {onClearErrors ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 shrink-0 text-xs"
          disabled={clearingErrors}
          onClick={onClearErrors}
        >
          {clearingErrors ? <Spinner className="mr-1.5 size-3" /> : null}
          Clear Sync Errors
        </Button>
      ) : null}
    </div>
  )
}

export function SystemOverview({
  telemetry,
  conflictCount,
}: {
  telemetry: Telemetry
  conflictCount: number
}) {
  const appHealth = appHealthStatus(telemetry?.appStatus ?? 'unknown')
  const systemHealth = systemHealthStatus(telemetry?.systemStatus ?? 'unknown')
  const booted = bootedAt(telemetry)
  const syncQueueDepth = telemetry?.syncQueueDepth ?? 0

  return (
    <section aria-label="System overview" className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2.5">
      <OverviewCard label="System Uptime" icon={<Clock3 className="size-3.5" aria-hidden />}>
        <p className="text-lg font-semibold leading-tight tabular-nums text-foreground">
          {formatUptime(telemetry?.uptimeSeconds)}
        </p>
        <p className="text-[11px] leading-snug text-muted-foreground">
          {booted ? `Up since ${booted}` : telemetry ? 'Boot time unavailable' : 'No telemetry'}
        </p>
      </OverviewCard>

      <OverviewCard label="App Uptime" icon={<Activity className="size-3.5" aria-hidden />}>
        <p className="text-lg font-semibold leading-tight tabular-nums text-foreground">
          {formatUptime(telemetry?.appUptimeSeconds)}
        </p>
        <p className="text-[11px] leading-snug text-muted-foreground">
          {telemetry?.appVersion ? `v${telemetry.appVersion}` : telemetry ? 'Version unavailable' : 'No telemetry'}
        </p>
      </OverviewCard>

      <OverviewCard label="App Health" icon={<HeartPulse className="size-3.5" aria-hidden />}>
        {telemetry ? (
          <StatusBadge tone={appHealth.tone} dot className="w-fit">
            {appHealth.label}
          </StatusBadge>
        ) : (
          <p className="text-lg font-semibold leading-tight text-foreground">—</p>
        )}
        <p className="text-[11px] leading-snug text-muted-foreground">{appHealthDetail(telemetry)}</p>
      </OverviewCard>

      <OverviewCard label="System Health" icon={<ShieldCheck className="size-3.5" aria-hidden />}>
        {telemetry ? (
          <StatusBadge tone={systemHealth.tone} dot className="w-fit">
            {systemHealth.label}
          </StatusBadge>
        ) : (
          <p className="text-lg font-semibold leading-tight text-foreground">—</p>
        )}
        <p className="text-[11px] leading-snug text-muted-foreground">
          {telemetry?.osName
            ? `${telemetry.osName}${telemetry.osArch ? ` · ${telemetry.osArch}` : ''}`
            : telemetry
              ? 'Operating system not reported'
              : 'No telemetry'}
        </p>
      </OverviewCard>

      <OverviewCard label="Sync Status" icon={<RefreshCw className="size-3.5" aria-hidden />}>
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-lg font-semibold leading-tight text-foreground">{telemetry?.syncStatus ?? '—'}</span>
          {conflictCount > 0 ? (
            <StatusBadge tone="danger">
              {conflictCount} conflict{conflictCount === 1 ? '' : 's'}
            </StatusBadge>
          ) : null}
        </div>
        <p className="text-[11px] leading-snug text-muted-foreground">
          {telemetry
            ? `Last sync ${telemetry.lastSyncAt ? formatRelative(telemetry.lastSyncAt) : 'not reported'}`
            : 'No telemetry'}
          {syncQueueDepth > 0 ? (
            <span className="block text-warning tabular-nums">{syncQueueDepth} queued operations</span>
          ) : null}
        </p>
      </OverviewCard>
    </section>
  )
}
