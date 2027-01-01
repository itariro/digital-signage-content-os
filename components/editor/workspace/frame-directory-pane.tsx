'use client'

import type { Ref, UIEvent } from 'react'
import { Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import type { Frame } from '../frame-switcher'
import { frameStatus } from '../frame-card'

export type DirectoryFilter = 'all' | 'physical' | 'virtual' | 'walls'

export type FrameGroup = { key: string; title: string; state: string | null; frames: Frame[] }

const FILTERS: { value: DirectoryFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'physical', label: 'Physical' },
  { value: 'virtual', label: 'Virtual' },
  { value: 'walls', label: 'Walls' },
]

const DOT: Record<string, string> = {
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-destructive',
  info: 'bg-primary',
  neutral: 'bg-muted-foreground/50',
}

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
  onOpenArranger?: (frameId?: string) => void
  onScroll: (event: UIEvent<HTMLDivElement>) => void
}) {
  return (
    <>
      <div className="flex flex-col gap-2 border-b border-border p-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" aria-hidden />
          <Input value={query} onChange={(event) => onQuery(event.target.value)} placeholder="Search frames…" aria-label="Search frames" className="pl-8" />
        </div>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Filter frames">
          {FILTERS.map((item) => (
            <Button key={item.value} type="button" size="sm" variant={filter === item.value ? 'secondary' : 'ghost'} aria-pressed={filter === item.value} className="h-7 px-2 text-xs" onClick={() => onFilter(item.value)}>
              {item.label}
            </Button>
          ))}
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
            <ul>
              {group.frames.map((frame) => {
                const status = frameStatus(frame)
                const selected = frame.id === selectedId
                return (
                  <li key={frame.id}>
                    <button
                      type="button"
                      data-frame-id={frame.id}
                      aria-pressed={selected}
                      aria-label={`Select ${frame.name}`}
                      onClick={() => onSelect(frame.id)}
                      onDoubleClick={() => onOpenEditor(frame.id)}
                      className={cn(
                        'flex min-h-11 w-full items-center gap-2.5 rounded-md border-l-2 px-2 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        selected ? 'border-primary bg-accent' : 'border-transparent hover:bg-secondary',
                      )}
                    >
                      <span className={cn('size-2 shrink-0 rounded-full', DOT[status.tone])} aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-foreground">{frame.name}</span>
                        <span className="block truncate text-[11px] text-muted-foreground">
                          {status.label}
                          {frame.layoutName ? ` · ${frame.layoutName}` : ''}
                        </span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>
    </>
  )
}
