'use client'

import { useState } from 'react'
import { AuditTab } from './frame-admin/audit-tab'
import { ConflictsTab } from './frame-admin/conflicts-tab'
import { DashboardTab } from './frame-admin/dashboard-tab'
import { FleetTab } from './frame-admin/fleet-tab'
import { FramesTab } from './frame-admin/frames-tab'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

export type AdminTab = 'frames' | 'conflicts' | 'audit' | 'fleet'

const TABS: { id: AdminTab; label: string }[] = [
  { id: 'frames', label: 'Frames' },
  { id: 'conflicts', label: 'Conflicts' },
  { id: 'audit', label: 'Audit' },
  { id: 'fleet', label: 'Fleet' },
]

export function FrameAdminPanel() {
  const [activeTab, setActiveTab] = useState<AdminTab>('frames')
  const [selectedFrameId, setSelectedFrameId] = useState<string | null>(null)

  // When a frame is selected from the fleet list, show its per-frame dashboard
  if (selectedFrameId) {
    return (
      <div className="flex min-h-full flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          <DashboardTab
            instanceId={selectedFrameId}
            onBack={() => setSelectedFrameId(null)}
          />
        </div>
      </div>
    )
  }

  return (
    <Tabs
      value={activeTab}
      onValueChange={(value) => setActiveTab(value as AdminTab)}
      className="flex min-h-full flex-col gap-0"
    >
      <TabsList variant="line" aria-label="Frame administration sections" className="flex group-data-horizontal/tabs:h-auto w-full shrink-0 rounded-none border-b border-border">
        {TABS.map((tab) => (
          <TabsTrigger key={tab.id} value={tab.id} className="min-h-12 flex-1 rounded-none">
            {tab.label}
          </TabsTrigger>
        ))}
      </TabsList>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <TabsContent value="frames"><FramesTab /></TabsContent>
        <TabsContent value="conflicts"><ConflictsTab /></TabsContent>
        <TabsContent value="audit"><AuditTab /></TabsContent>
        <TabsContent value="fleet">
          <FleetTab
            onSelectFrame={(id) => {
              setSelectedFrameId(id)
            }}
          />
        </TabsContent>
      </div>
    </Tabs>
  )
}
