'use client'

import type { ReactNode } from 'react'
import type { InstanceDashboardData } from '@/lib/console/telemetry-types'
import { CONNECTION_STATE, formatRelative } from './format'
import { StatusBadge } from './status-badge'

export function FrameDashboardHeader({
  instance,
  frame,
  telemetry,
  backControl,
  mode = 'console',
}: {
  instance: InstanceDashboardData['instance']
  frame: InstanceDashboardData['frame']
  telemetry: InstanceDashboardData['telemetry']
  backControl?: ReactNode
  mode?: 'console' | 'local'
}) {
  const connection = CONNECTION_STATE[instance.connectionState] ?? CONNECTION_STATE.never_seen

  return (
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-2">
        {backControl}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate text-lg font-semibold tracking-tight text-foreground">
              {mode === 'local' ? 'This frame' : frame?.name ?? instance.id}
            </h2>
            <StatusBadge tone={connection.tone} dot>
              {connection.label}
            </StatusBadge>
            {telemetry?.updateAvailable && telemetry.latestVersion ? (
              <StatusBadge tone="info">Update v{telemetry.latestVersion} available</StatusBadge>
            ) : null}
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] leading-snug text-muted-foreground">
            <span>{instance.id}</span>
            <span aria-hidden="true">·</span>
            <span>Last seen {formatRelative(instance.lastSeenAt)}</span>
            {frame?.revision != null ? (
              <>
                <span aria-hidden="true">·</span>
                <span>rev {frame.revision}</span>
              </>
            ) : null}
            {frame ? (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {frame.resolutionWidth}×{frame.resolutionHeight}
                </span>
              </>
            ) : null}
          </p>
        </div>
      </div>
      {telemetry ? (
        <div className="shrink-0 text-right text-[11px] leading-snug text-muted-foreground">
          {telemetry.hostname ? <p className="font-mono">Host {telemetry.hostname}</p> : null}
          <p>Reported {formatRelative(telemetry.reportedAt)}</p>
        </div>
      ) : null}
    </header>
  )
}
