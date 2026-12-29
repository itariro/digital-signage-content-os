'use client'

import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export function CanvasSidebarLayout({ children }: { children: ReactNode }) {
  return (
    <div className="@container flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col @3xl:flex-row">{children}</div>
    </div>
  )
}

export function CanvasSidebar({
  title,
  count,
  actions,
  children,
}: {
  title: string
  count: number
  actions?: ReactNode
  children: ReactNode
}) {
  return (
    <aside
      aria-label={title}
      className="flex max-h-[max(45%,12rem)] min-h-0 w-full shrink-0 flex-col border-b border-border bg-sidebar @3xl:h-full @3xl:max-h-none @3xl:w-72 @3xl:border-b-0 @3xl:border-r @4xl:w-80"
    >
      <div className="shrink-0 space-y-2.5 border-b border-border px-3 py-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="truncate text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            {title}
          </h2>
          <span className="text-[11px] font-medium tabular-nums text-muted-foreground">{count}</span>
        </div>
        {actions ? <div className="flex flex-col gap-1.5">{actions}</div> : null}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
    </aside>
  )
}

export function CanvasSidebarList({ children }: { children: ReactNode }) {
  return <ul className="flex flex-col gap-0.5 p-2">{children}</ul>
}

export function CanvasSidebarEmpty({ children }: { children: ReactNode }) {
  return <p className="px-3 py-4 text-xs leading-relaxed text-muted-foreground">{children}</p>
}

export function CanvasSidebarItem({
  selected,
  onSelect,
  title,
  meta,
  badge,
}: {
  selected: boolean
  onSelect: () => void
  title: string
  meta: string
  badge?: ReactNode
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        aria-current={selected ? 'true' : undefined}
        className={cn(
          'group relative flex w-full items-start gap-2 rounded-md py-2 pl-3 pr-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring',
          selected ? 'bg-sidebar-accent text-sidebar-accent-foreground' : 'text-sidebar-foreground hover:bg-muted/70',
        )}
      >
        <span
          aria-hidden
          className={cn(
            'absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-primary transition-opacity',
            selected ? 'opacity-100' : 'opacity-0',
          )}
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium leading-tight">{title}</span>
          <span className="mt-1 block truncate font-mono text-[11px] leading-tight text-muted-foreground">
            {meta}
          </span>
        </span>
        {badge ? <span className="mt-px shrink-0">{badge}</span> : null}
      </button>
    </li>
  )
}

export function CanvasDetail({ children }: { children: ReactNode }) {
  return (
    <div className="@container min-h-0 flex-1 overflow-y-auto overscroll-contain bg-background">
      <div className="flex min-h-full flex-col gap-4 p-4 @xl:p-5">{children}</div>
    </div>
  )
}
