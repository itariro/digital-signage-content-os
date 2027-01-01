'use client'

import { useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { AuditTab } from './frame-admin/audit-tab'
import { ConflictsTab } from './frame-admin/conflicts-tab'
import { FramesTab } from './frame-admin/frames-tab'
import { FrameAdminDashboard } from './frame-admin/frame-admin-dashboard'
import type { FrameAdminSubView, FrameAdminView } from './frame-admin/views'

export type { FrameAdminView } from './frame-admin/views'

const SUB_VIEWS: Record<FrameAdminSubView, { title: string; description: string }> = {
  frames: {
    title: 'Enrollment & codes',
    description: 'Registered frames and one-time enrollment codes',
  },
  conflicts: {
    title: 'Conflicts',
    description: 'Open and rejected sync conflicts across enrolled frames',
  },
  audit: {
    title: 'Activity log',
    description: 'Recent frame administration activity',
  },
}

export function FrameAdminPanel({
  local = false,
  initialSelectedId = null,
  initialView = 'dashboard',
}: {
  local?: boolean
  initialSelectedId?: string | null
  initialView?: FrameAdminView
}) {
  const [view, setView] = useState<FrameAdminView>(initialView)
  const [selectedFrameId, setSelectedFrameId] = useState<string | null>(initialSelectedId)

  if (local) {
    return (
      <div className="@container flex h-full min-h-0 flex-col bg-background text-foreground">
        <FrameAdminDashboard mode="local" />
      </div>
    )
  }

  if (view === 'dashboard') {
    return (
      <FrameAdminDashboard
        selectedId={selectedFrameId}
        onSelectFrame={setSelectedFrameId}
        onOpenView={setView}
      />
    )
  }

  const meta = SUB_VIEWS[view]

  return (
    <div className="@container flex h-full min-h-0 flex-col bg-background text-foreground">
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="flex flex-col gap-4 p-4 lg:p-5">
          <header className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 shrink-0 gap-1 px-2 text-xs"
                onClick={() => setView('dashboard')}
              >
                <ArrowLeft className="size-3.5" aria-hidden />
                Back to fleet
              </Button>
              <div className="min-w-0">
                <h2 className="truncate text-lg font-semibold tracking-tight text-foreground">{meta.title}</h2>
                <p className="mt-1 font-mono text-[11px] leading-snug text-muted-foreground">{meta.description}</p>
              </div>
            </div>
          </header>
          {view === 'frames' && <FramesTab />}
          {view === 'conflicts' && <ConflictsTab />}
          {view === 'audit' && <AuditTab />}
        </div>
      </div>
    </div>
  )
}
