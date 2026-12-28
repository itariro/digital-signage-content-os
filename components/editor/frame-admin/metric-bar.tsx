import { cn } from '@/lib/utils'
import type { StatusTone } from './format'

const TONE_FILL: Record<StatusTone, string> = {
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-destructive',
  neutral: 'bg-muted-foreground',
  info: 'bg-primary',
}

export function MetricBar({
  pct,
  tone = 'info',
  label,
  className,
}: {
  pct: number | null | undefined
  tone?: StatusTone
  label: string
  className?: string
}) {
  const value = pct == null || !Number.isFinite(pct) ? null : Math.min(100, Math.max(0, pct))
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value ?? undefined}
      className={cn('h-1 w-full overflow-hidden rounded-full bg-muted', className)}
    >
      {value != null ? (
        <div
          className={cn('h-full rounded-full transition-[width] duration-500', TONE_FILL[tone])}
          style={{ width: `${value}%` }}
        />
      ) : null}
    </div>
  )
}
