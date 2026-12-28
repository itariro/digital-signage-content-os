'use client'

import type { ReactNode } from 'react'

/**
 * Panel shell shared by the frame console dashboard and the administration
 * sub-views so their headers, borders, and density stay identical.
 */
export function ConsolePanel({
  title,
  subtitle,
  meta,
  actions,
  headingId,
  children,
}: {
  title: string
  subtitle?: string
  meta?: ReactNode
  actions?: ReactNode
  headingId?: string
  children: ReactNode
}) {
  return (
    <section
      aria-labelledby={headingId}
      aria-label={headingId ? undefined : title}
      className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-card"
    >
      <header className="flex shrink-0 flex-wrap items-start justify-between gap-2 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <h3 id={headingId} className="text-sm font-semibold text-foreground">
            {title}
          </h3>
          {subtitle ? <p className="mt-0.5 text-[11px] text-muted-foreground">{subtitle}</p> : null}
        </div>
        {meta || actions ? (
          <div className="flex shrink-0 items-center gap-2">
            {meta}
            {actions}
          </div>
        ) : null}
      </header>
      {children}
    </section>
  )
}
