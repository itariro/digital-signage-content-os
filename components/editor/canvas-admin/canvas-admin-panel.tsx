'use client'

import { useState } from 'react'
import { Activity, GalleryVerticalEnd, LayoutTemplate } from 'lucide-react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { AlbumsTab } from './albums-tab'
import { LayoutsTab } from './layouts-tab'
import { StatusTab } from './status-tab'

export type CanvasAdminTab = 'layouts' | 'albums' | 'status'

const TABS: { id: CanvasAdminTab; label: string }[] = [
  { id: 'layouts', label: 'Layouts' },
  { id: 'albums', label: 'Albums' },
  { id: 'status', label: 'Status' },
]

const TAB_ICONS: Record<CanvasAdminTab, typeof LayoutTemplate> = {
  layouts: LayoutTemplate,
  albums: GalleryVerticalEnd,
  status: Activity,
}

export function CanvasAdminPanel() {
  const [activeTab, setActiveTab] = useState<CanvasAdminTab>('layouts')

  return (
    <Tabs
      value={activeTab}
      onValueChange={(value) => setActiveTab(value as CanvasAdminTab)}
      className="flex h-full min-h-0 flex-col gap-0 bg-background text-foreground"
    >
      <div className="sticky top-0 z-10 shrink-0 bg-background/95 backdrop-blur">
        <TabsList variant="line" aria-label="Canvas administration sections" className="flex h-10 w-full shrink-0 items-stretch rounded-none border-b border-border p-0 group-data-horizontal/tabs:h-10">
          {TABS.map((tab) => {
            const Icon = TAB_ICONS[tab.id]
            return (
              <TabsTrigger
                key={tab.id}
                value={tab.id}
                className="h-full flex-1 rounded-none group-data-horizontal/tabs:after:bottom-[-1px]"
              >
                <Icon className="size-3.5" aria-hidden />
                {tab.label}
              </TabsTrigger>
            )
          })}
        </TabsList>
      </div>

      <TabsContent value="layouts" className="mt-0 flex min-h-0 flex-1 flex-col focus-visible:outline-none">
        <LayoutsTab />
      </TabsContent>
      <TabsContent value="albums" className="mt-0 flex min-h-0 flex-1 flex-col focus-visible:outline-none">
        <AlbumsTab />
      </TabsContent>
      <TabsContent
        value="status"
        className="mt-0 min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 lg:p-5 focus-visible:outline-none"
      >
        <StatusTab />
      </TabsContent>
    </Tabs>
  )
}
