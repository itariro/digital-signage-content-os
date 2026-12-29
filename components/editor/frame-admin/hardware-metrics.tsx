'use client'

import { Cpu, HardDrive, MemoryStick } from 'lucide-react'
import { computeUsagePct, type InstanceDashboardData } from '@/lib/console/telemetry-types'
import { formatBytes, formatPercent, metricTone } from './format'
import { MetricBar } from './metric-bar'
import { Sparkline, type MetricHistory } from './sparkline'

type Telemetry = InstanceDashboardData['telemetry']

function HardwareSection({
  label,
  icon,
  pct,
  history,
  detail,
}: {
  label: string
  icon: React.ReactNode
  pct: number | null
  history: number[]
  detail: string
}) {
  return (
    <section aria-label={`${label} utilisation`} className="min-w-0 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            {icon}
            {label}
          </h3>
          <p className="mt-1.5 text-2xl font-semibold leading-none tabular-nums text-foreground">
            {formatPercent(pct)}
          </p>
        </div>
        <Sparkline values={history} label={label} className="mt-1 h-8 w-24 shrink-0 text-primary sm:w-28" />
      </div>
      <MetricBar pct={pct} tone={metricTone(pct)} label={`${label} utilisation`} className="mt-2.5" />
      <p className="mt-2 text-[11px] leading-snug tabular-nums text-muted-foreground">{detail}</p>
    </section>
  )
}

function loadSummary(telemetry: NonNullable<Telemetry>): string | null {
  const loads = [telemetry.loadAvg1m, telemetry.loadAvg5m, telemetry.loadAvg15m]
  const cores = telemetry.cpuCores != null ? `${telemetry.cpuCores} core${telemetry.cpuCores === 1 ? '' : 's'}` : null
  if (loads.every((value) => value == null) && !cores) return null
  const parts: string[] = []
  if (loads.some((value) => value != null)) {
    parts.push(`load ${loads.map((value) => (value == null ? '—' : value.toFixed(2))).join(' / ')}`)
  }
  if (cores) parts.push(cores)
  return parts.join(' · ')
}

export function HardwareMetrics({
  telemetry,
  history,
}: {
  telemetry: Telemetry
  history: MetricHistory
}) {
  const cpuPct = telemetry?.cpuUsagePct ?? null
  const memoryPct = telemetry ? computeUsagePct(telemetry.memoryUsedBytes, telemetry.memoryTotalBytes) : null
  const storagePct = telemetry ? computeUsagePct(telemetry.storageUsedBytes, telemetry.storageTotalBytes) : null

  const cpuDetail = telemetry ? loadSummary(telemetry) ?? 'Load averages not reported' : 'No reading reported'
  const memoryDetail = telemetry
    ? telemetry.memoryUsedBytes != null && telemetry.memoryTotalBytes != null
      ? `${formatBytes(telemetry.memoryUsedBytes)} / ${formatBytes(telemetry.memoryTotalBytes)} used`
      : 'Memory totals not reported'
    : 'No reading reported'
  const storageDetail = telemetry
    ? telemetry.storageFreeBytes != null && telemetry.storageTotalBytes != null
      ? `${formatBytes(telemetry.storageFreeBytes)} free of ${formatBytes(telemetry.storageTotalBytes)}`
      : 'Storage totals not reported'
    : 'No reading reported'

  return (
    <section
      aria-label="Hardware utilisation"
      className="overflow-hidden rounded-lg border border-border bg-card"
    >
      <div className="grid grid-cols-1 divide-y divide-border @2xl:grid-cols-3 @2xl:divide-x @2xl:divide-y-0">
        <HardwareSection
          label="CPU"
          icon={<Cpu className="size-3.5" aria-hidden />}
          pct={cpuPct}
          history={history.cpu}
          detail={cpuDetail}
        />
        <HardwareSection
          label="Memory"
          icon={<MemoryStick className="size-3.5" aria-hidden />}
          pct={memoryPct}
          history={history.memory}
          detail={memoryDetail}
        />
        <HardwareSection
          label="Storage"
          icon={<HardDrive className="size-3.5" aria-hidden />}
          pct={storagePct}
          history={history.storage}
          detail={storageDetail}
        />
      </div>
    </section>
  )
}
