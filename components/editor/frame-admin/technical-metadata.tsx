'use client'

import { useState } from 'react'
import { ChevronDown, Settings2 } from 'lucide-react'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import type { InstanceDashboardData } from '@/lib/console/telemetry-types'
import { cn } from '@/lib/utils'
import { formatBytes, formatDateTime } from './format'

const KNOWN_DETAIL_KEYS = new Set([
  'cpuModel',
  'heapUsedBytes',
  'syncEnabled',
  'syncIntervalMinutes',
  'syncFailedCount',
  'lastBackup',
  'healthChecks',
  'dependencies',
])

function metadataValue(value: unknown): string | null {
  if (value == null || value === '') return null
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

/** Ordered label/value pairs built only from data the frame actually reported. */
export function buildMetadataEntries(data: InstanceDashboardData): Array<[string, string]> {
  const entries: Array<[string, string]> = []
  const seen = new Set<string>()
  const add = (label: string, value: string | number | boolean | null | undefined) => {
    if (value == null || value === '') return
    const key = label.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    entries.push([label, String(value)])
  }

  const t = data.telemetry
  if (t) {
    add('App', t.appVersion ? `v${t.appVersion}` : null)
    add('Installer', t.installerVersion ? `v${t.installerVersion}` : null)
    add('Node', t.nodeVersion)

    for (const [name, version] of Object.entries(t.details?.dependencies ?? {})) {
      add(name.toLowerCase() === 'next' ? 'Next.js' : name, version)
    }
    if (t.nextVersion) add('Next.js', t.nextVersion)

    add('OS', t.osName ? `${t.osName}${t.osArch ? ` ${t.osArch}` : ''}` : null)
    add('Host', t.hostname)
    if (t.details?.cpuModel) add('CPU', t.details.cpuModel)
    add('Cores', t.cpuCores)
    if (t.details?.heapUsedBytes != null) add('Heap used', formatBytes(t.details.heapUsedBytes))
    if (t.memoryRssBytes != null) add('Memory RSS', formatBytes(t.memoryRssBytes))
    if (t.details?.syncIntervalMinutes != null) add('Sync interval', `${t.details.syncIntervalMinutes} min`)
    if (t.details?.syncEnabled != null) add('Sync enabled', t.details.syncEnabled ? 'Yes' : 'No')
    if (t.details?.syncFailedCount != null) add('Failed syncs', t.details.syncFailedCount)
    if (t.details?.lastBackup) add('Last backup', formatDateTime(t.details.lastBackup))
    add('Update channel', t.updateChannel)
    add('Latest release', t.latestVersion ? `v${t.latestVersion}` : null)
    if (t.details?.healthChecks?.length) {
      const passing = t.details.healthChecks.filter((check) => check.ok).length
      add('Health checks', `${passing} of ${t.details.healthChecks.length} passing`)
    }
  }

  if (data.frame) {
    add('Frame revision', data.frame.revision != null ? `rev ${data.frame.revision}` : null)
    add(
      'Resolution',
      `${data.frame.resolutionWidth} × ${data.frame.resolutionHeight}`,
    )
    if (data.frame.screenWidthMm != null && data.frame.screenHeightMm != null) {
      add('Screen size', `${data.frame.screenWidthMm} × ${data.frame.screenHeightMm} mm`)
    }
  }
  if (data.canvas) {
    add(
      'Canvas revision',
      `rev ${data.canvas.revision}${data.canvas.reportedRevision != null ? ` (seen ${data.canvas.reportedRevision})` : ''}`,
    )
    if (data.canvas.fpsAvg != null) add('Canvas FPS', data.canvas.fpsAvg.toFixed(1))
  }
  add('Registered', data.instance.createdAt ? formatDateTime(data.instance.createdAt) : null)

  if (t?.details) {
    for (const [key, value] of Object.entries(t.details)) {
      if (KNOWN_DETAIL_KEYS.has(key)) continue
      const rendered = metadataValue(value)
      if (rendered != null) add(key, rendered)
    }
  }

  return entries
}

export function TechnicalMetadata({ data }: { data: InstanceDashboardData }) {
  const [open, setOpen] = useState(true)
  const entries = buildMetadataEntries(data)

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="min-w-0">
      <section className="overflow-hidden rounded-lg border border-border bg-card">
        <CollapsibleTrigger
          render={(triggerProps) => (
            <button
              {...triggerProps}
              type="button"
              aria-controls="technical-metadata-panel"
              className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left hover:bg-muted/30 focus-visible:outline-2 focus-visible:outline-ring"
            >
              <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                <Settings2 className="size-3.5 text-muted-foreground" aria-hidden />
                Technical Metadata
              </span>
              <ChevronDown
                className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')}
                aria-hidden
              />
            </button>
          )}
        />
        <CollapsibleContent id="technical-metadata-panel">
          <div className="border-t border-border px-4 py-3">
            {entries.length === 0 ? (
              <p className="text-xs text-muted-foreground">No metadata reported yet.</p>
            ) : (
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 xl:grid-cols-3">
                {entries.map(([label, value]) => (
                  <div key={label} className="min-w-0">
                    <dt
                      className="truncate text-[10px] font-medium uppercase tracking-wider text-muted-foreground"
                      title={label}
                    >
                      {label}
                    </dt>
                    <dd
                      className="break-words font-mono text-[11px] leading-snug text-foreground"
                      title={value}
                    >
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
        </CollapsibleContent>
      </section>
    </Collapsible>
  )
}
