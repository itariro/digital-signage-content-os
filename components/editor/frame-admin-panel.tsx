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

  if (selectedFrameId) {
    return (
      <div className="flex min-h-full flex-col bg-background">
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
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
      className="flex min-h-full flex-col gap-0 bg-background"
    >
      <TabsList
        variant="line"
        aria-label="Frame administration sections"
        className="flex h-auto w-full shrink-0 rounded-none border-b border-border bg-card/40 px-1"
      >
        {TABS.map((tab) => (
          <TabsTrigger
            key={tab.id}
            value={tab.id}
            className="min-h-11 flex-1 rounded-none text-xs font-medium tracking-wide"
          >
            {tab.label}
          </TabsTrigger>
        ))}
      </TabsList>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <TabsContent value="frames" className="mt-0">
          <FramesTab />
        </TabsContent>
        <TabsContent value="conflicts" className="mt-0">
          <ConflictsTab />
        </TabsContent>
        <TabsContent value="audit" className="mt-0">
          <AuditTab />
        </TabsContent>
        <TabsContent value="fleet" className="mt-0">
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