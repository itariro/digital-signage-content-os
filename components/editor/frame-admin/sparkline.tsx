import { cn } from '@/lib/utils'

export const MAX_HISTORY_SAMPLES = 24

export type MetricHistory = { cpu: number[]; memory: number[]; storage: number[] }

export function emptyMetricHistory(): MetricHistory {
  return { cpu: [], memory: [], storage: [] }
}

type Sample = { cpu?: number | null; memory?: number | null; storage?: number | null }

/** Append real polled readings (percent) to a bounded in-memory session history. */
export function appendSample(history: MetricHistory, sample: Sample): MetricHistory {
  const push = (values: number[], next: number | null | undefined) => {
    if (next == null || !Number.isFinite(next)) return values
    return [...values, Math.min(100, Math.max(0, next))].slice(-MAX_HISTORY_SAMPLES)
  }
  const cpu = push(history.cpu, sample.cpu)
  const memory = push(history.memory, sample.memory)
  const storage = push(history.storage, sample.storage)
  if (cpu === history.cpu && memory === history.memory && storage === history.storage) return history
  return { cpu, memory, storage }
}

export function Sparkline({
  values,
  label,
  className,
}: {
  values: number[]
  label: string
  className?: string
}) {
  if (values.length < 2) return null
  const latest = values[values.length - 1]
  const points = values
    .map((value, index) => {
      const x = (index / (values.length - 1)) * 100
      const y = 27 - (Math.min(100, Math.max(0, value)) / 100) * 26
      return `${x.toFixed(2)},${y.toFixed(2)}`
    })
    .join(' ')
  return (
    <svg
      role="img"
      aria-label={`${label} trend from ${values.length} readings, latest ${Math.round(latest * 10) / 10}%`}
      viewBox="0 0 100 28"
      preserveAspectRatio="none"
      className={cn('h-7 w-full overflow-visible', className)}
    >
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
        points={points}
      />
    </svg>
  )
}
