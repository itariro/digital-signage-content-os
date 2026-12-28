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

export function FrameAdminPanel() {
  const [view, setView] = useState<FrameAdminView>('dashboard')
  const [selectedFrameId, setSelectedFrameId] = useState<string | null>(null)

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
    <div className="frame-console flex h-full min-h-0 flex-col bg-background text-foreground">
      <header className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2">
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
          <h2 className="truncate text-sm font-semibold text-foreground">{meta.title}</h2>
          <p className="truncate text-[11px] text-muted-foreground">{meta.description}</p>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
        {view === 'frames' && <FramesTab />}
        {view === 'conflicts' && <ConflictsTab />}
        {view === 'audit' && <AuditTab />}
      </div>
    </div>
  )
}
