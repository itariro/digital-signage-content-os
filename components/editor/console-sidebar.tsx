'use client'

import type { LucideIcon } from 'lucide-react'
import { ThemeToggle } from './top-bar'
import { IconButton } from './controls'

export type ConsoleSidebarItem = {
  id: string
  label: string
  icon: LucideIcon
  active?: boolean
  current?: boolean
  className?: string
}

export function ConsoleSidebar({
  view,
  items,
  onSelect,
}: {
  view: 'workspace' | 'editor'
  items: ConsoleSidebarItem[]
  onSelect: (id: string, trigger: HTMLButtonElement) => void
}) {
  return (
    <nav
      aria-label={view === 'workspace' ? 'Workspace sections' : 'Editor sections'}
      className="editor-panel flex w-10 shrink-0 flex-col items-center gap-0.5 overflow-y-auto border-r border-border py-2"
    >
      {items.map(({ id, label, icon: Icon, active, current, className }) => (
        <IconButton
          key={id}
          label={label}
          active={active}
          aria-expanded={current ? undefined : active}
          aria-controls={current ? undefined : 'editor-drawer'}
          aria-current={current ? 'page' : undefined}
          className={className}
          onClick={(event) => onSelect(id, event.currentTarget)}
        >
          <Icon aria-hidden />
        </IconButton>
      ))}
      <div className="mt-auto border-t border-border pt-2">
        <ThemeToggle />
      </div>
    </nav>
  )
}
