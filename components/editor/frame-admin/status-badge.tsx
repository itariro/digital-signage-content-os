import type { ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import type { StatusTone } from './format'

const TONE_CLASSES: Record<StatusTone, string> = {
  success: 'border-success/40 bg-success/10 text-success',
  warning: 'border-warning/40 bg-warning/10 text-warning',
  danger: 'border-destructive/40 bg-destructive/10 text-destructive',
  neutral: 'border-border bg-muted/60 text-muted-foreground',
  info: 'border-primary/40 bg-primary/10 text-primary',
}

export function StatusBadge({
  tone,
  children,
  dot = false,
  className,
}: {
  tone: StatusTone
  children: ReactNode
  dot?: boolean
  className?: string
}) {
  return (
    <Badge
      variant="outline"
      className={cn('h-5 shrink-0 gap-1 rounded-full px-1.5 text-[10px] font-medium leading-none', TONE_CLASSES[tone], className)}
    >
      {dot ? <span aria-hidden="true" className="size-1.5 rounded-full bg-current" /> : null}
      {children}
    </Badge>
  )
}
