'use client'

import type { Ref, UIEvent } from 'react'
import { MonitorPlay } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ItemGroup } from '@/components/ui/item'
import type { Frame } from '../frame-switcher'
import { FrameCard } from '../frame-card'
import { FrameAddMenu } from './frame-add-menu'

export type DirectoryFilter = 'all' | 'physical' | 'virtual' | 'walls'

export type FrameGroup = { key: string; title: string; state: string | null; frames: Frame[] }

const FILTERS: { value: DirectoryFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'physical', label: 'Physical' },
  { value: 'virtual', label: 'Virtual' },
  { value: 'walls', label: 'Walls' },
]

export function FrameDirectoryPane({
  groups,
  selectedId,
  query,
  filter,
  listRef,
  onQuery,
  onFilter,
  onSelect,
  onOpenEditor,
  onOpenCanvas,
  onCreateVirtual,
  onEnrollPhysical,
  onCreateWall,
  onOpenArranger,
  onScroll,
}: {
  groups: FrameGroup[]
  selectedId: string | null
  query: string
  filter: DirectoryFilter
  listRef: Ref<HTMLDivElement>
  onQuery: (value: string) => void
  onFilter: (value: DirectoryFilter) => void
  onSelect: (id: string) => void
  onOpenEditor: (id: string) => void
  onOpenCanvas: () => void
  onCreateVirtual: () => void
  onEnrollPhysical: () => void
  onCreateWall: () => void
  onOpenArranger?: (frameId?: string) => void
  onScroll: (event: UIEvent<HTMLDivElement>) => void
}) {
  return (
    <>
      <div className="flex flex-col gap-2 border-b border-border p-2">
        <FrameAddMenu
          query={query}
          onQuery={onQuery}
          onCreateVirtual={onCreateVirtual}
          onEnrollPhysical={onEnrollPhysical}
          onCreateWall={onCreateWall}
        />
        <div className="flex flex-wrap gap-1" role="group" aria-label="Filter workspace assets">
          {FILTERS.map((item) => (
            <Button key={item.value} type="button" size="sm" variant={filter === item.value ? 'secondary' : 'ghost'} aria-pressed={filter === item.value} className="h-7 px-2 text-xs" onClick={() => onFilter(item.value)}>
              {item.label}
            </Button>
          ))}
          <Button type="button" size="sm" variant="ghost" className="h-7 gap-1 px-2 text-xs" onClick={onOpenCanvas}>
            <MonitorPlay className="size-3.5" aria-hidden />
            Canvas
          </Button>
        </div>
      </div>
      <div ref={listRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
        {groups.length === 0 && <p className="py-6 text-center text-xs text-muted-foreground">No frames match those filters.</p>}
        {groups.map((group) => (
          <section key={group.key} aria-label={group.title} className="mb-3">
            <div className="flex items-center gap-2 px-2 py-1">
              <h3 className="truncate text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{group.title}</h3>
              {group.state && <span className="text-[10px] capitalize text-muted-foreground">{group.state}</span>}
              {group.key.startsWith('wall:') && onOpenArranger && (
                <button type="button" onClick={() => onOpenArranger(group.frames[0]?.id)} className="ml-auto shrink-0 text-[11px] font-medium text-primary hover:underline">
                  Arrange
                </button>
              )}
            </div>
            <ItemGroup className="gap-2">
              {group.frames.map((frame) => (
                <FrameCard
                  key={frame.id}
                  frame={frame}
                  size="S"
                  selected={frame.id === selectedId}
                  showOutputLine={false}
                  onSelect={onSelect}
                  onOpenEditor={onOpenEditor}
                />
              ))}
            </ItemGroup>
          </section>
        ))}
      </div>
    </>
  )
}
