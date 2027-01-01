'use client'

import { Activity } from 'lucide-react'
import type { Frame } from '@/lib/frame-directory'
import { DashboardTab } from '../frame-admin/dashboard-tab'

export function FramePerformance({ frame }: { frame: Frame }) {
  const type = frame.type ?? (frame.id === 'home' ? 'local' : 'virtual')

  if (type === 'physical') {
    return (
      <div className="h-full min-h-0 overflow-y-auto">
        <DashboardTab key={frame.id} instanceId={frame.id} />
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 items-center justify-center overflow-y-auto p-6">
      <div className="flex max-w-sm flex-col items-center gap-2 rounded-lg border border-dashed border-border bg-card p-6 text-center">
        <Activity className="size-5 text-muted-foreground" aria-hidden />
        <h3 className="text-sm font-semibold text-foreground">Performance data unavailable</h3>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {type === 'pending'
            ? 'Performance metrics appear after this physical frame checks in.'
            : type === 'local'
              ? 'Local browser displays do not report device telemetry through the console.'
              : 'Virtual frames do not report device telemetry.'}
        </p>
      </div>
    </div>
  )
}
