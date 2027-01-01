'use client'

import type { ReactNode } from 'react'
import { ExternalLink, Monitor, MonitorPlay } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle } from '@/components/ui/item'
import type { Frame, FrameType } from '@/lib/frame-directory'
import { cn } from '@/lib/utils'
import { StatusBadge } from './frame-admin/status-badge'
import type { StatusTone } from './frame-admin/format'

export type FrameCardSize = 'S' | 'M' | 'L'

export type FrameCardProps = {
  frame: Frame
  size?: FrameCardSize
  selected?: boolean
  onSelect?: (id: string) => void
  onOpenEditor?: (id: string) => void
  onViewDetails?: (id: string) => void
  showDetailsButton?: boolean
  showOutputLine?: boolean
  compact?: boolean
  telemetry?: ReactNode
  actions?: ReactNode
}

const TYPE_LABEL: Record<FrameType, string> = {
  physical: 'Physical',
  virtual: 'Virtual',
  pending: 'Pending',
  local: 'Local',
}

const TYPE_COLOR: Record<FrameType, string> = {
  physical: 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300',
  virtual: 'border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300',
  pending: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  local: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
}

function frameType(frame: Frame): FrameType {
  if (frame.type) return frame.type
  if (frame.id === 'home') return 'local'
  return 'virtual'
}

export function frameStatus(frame: Frame): { label: string; tone: StatusTone } {
  if (frame.needsAttention) return { label: 'Needs attention', tone: 'danger' }
  if (frame.type === 'pending') return { label: 'Awaiting check-in', tone: 'warning' }
  const mode = frame.output?.mode
  if (mode === 'canvas') return { label: 'On wall', tone: 'info' }
  if (mode === 'identify') return { label: 'Identify', tone: 'warning' }
  if (mode === 'scheduled') return { label: 'Scheduled', tone: 'warning' }
  if (frame.enrollment?.lastError) return { label: 'Sync error', tone: 'danger' }
  if (frame.enrollment?.paired) return { label: 'Online', tone: 'success' }
  if (frameType(frame) === 'local') return { label: 'Local', tone: 'neutral' }
  return { label: 'Available', tone: 'neutral' }
}

function outputLine(frame: Frame): string | null {
  const mode = frame.output?.mode
  if (!frame.output) return null
  if (mode === 'canvas') return frame.output.canvasName ? `Canvas deployment · ${frame.output.canvasName}` : 'Canvas deployment active'
  if (mode === 'identify') return 'Identify mode active'
  if (mode === 'scheduled') return frame.output.canvasName ? `Scheduled ${frame.output.canvasName}` : 'Scheduled deployment'
  if (mode === 'local') return 'Using local layout'
  return 'Display output'
}

export function FrameCard({
  frame,
  size = 'M',
  selected = false,
  onSelect,
  onOpenEditor,
  onViewDetails,
  showDetailsButton = false,
  showOutputLine = true,
  compact = false,
  telemetry,
  actions,
}: FrameCardProps) {
  const type = frameType(frame)
  const status = frameStatus(frame)
  const line = outputLine(frame)
  const typeLabel = frame.needsAttention === 'revoked'
    ? 'Revoked'
    : frame.needsAttention === 'missing-document'
      ? 'Missing record'
      : TYPE_LABEL[type]
  const typeAndStatus = status.label === typeLabel ? typeLabel : `${typeLabel}, ${status.label}`

  if (size === 'S') {
    return (
      <Item
        role="listitem"
        data-frame-id={frame.id}
        variant="outline"
        size="sm"
        className={cn(
          'gap-2.5 p-2',
          selected ? 'border-primary bg-primary/5 ring-1 ring-primary/30' : 'hover:border-muted-foreground/50',
          type === 'virtual' && 'border-dashed',
        )}
      >
        <button
          type="button"
          onClick={() => onSelect?.(frame.id)}
          onDoubleClick={() => onOpenEditor?.(frame.id)}
          aria-pressed={selected}
          aria-label={`Select ${frame.name}, ${typeAndStatus}`}
          className="flex min-h-8 w-full min-w-0 items-center gap-2.5 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ItemMedia variant="image" className="rounded-md border border-border bg-muted text-muted-foreground">
            <MonitorPlay className="size-4" aria-hidden />
          </ItemMedia>
          <ItemContent className="min-w-0 gap-0.5">
            <ItemTitle className="w-full min-w-0 gap-1.5">
              <span className="min-w-0 flex-1 truncate">{frame.name}</span>
              <Badge variant="secondary" className={`shrink-0 text-[9px] ${TYPE_COLOR[type]}`}>
                {typeLabel}
              </Badge>
            </ItemTitle>
            <ItemDescription className="truncate font-mono text-[10px]">
              {frame.id} · {frame.resolutionWidth} × {frame.resolutionHeight}
            </ItemDescription>
            {(frame.wall || frame.layoutName || (showOutputLine && line)) && (
              <ItemDescription className="truncate text-[10px]">
                {frame.wall
                  ? `${frame.wall.name} · R${frame.wall.row} C${frame.wall.col}`
                  : frame.layoutName ?? line}
              </ItemDescription>
            )}
          </ItemContent>
          {status.label !== typeLabel && (
            <ItemContent className="w-fit flex-none items-end gap-0">
              <StatusBadge tone={status.tone} dot>
                {status.label}
              </StatusBadge>
            </ItemContent>
          )}
        </button>
      </Item>
    )
  }

  const sizeClasses: Record<FrameCardSize, string> = {
    S: 'p-2',
    M: compact ? 'p-2' : 'p-3',
    L: 'p-4',
  }
  const previewClasses: Record<FrameCardSize, string> = {
    S: 'max-w-16',
    M: compact ? 'max-w-20' : 'max-w-24',
    L: 'max-w-32',
  }
  const portrait = frame.resolutionHeight > frame.resolutionWidth
  const aspect = portrait ? 'aspect-[9/16]' : 'aspect-[16/9]'

  return (
    <article
      className={[
        'group min-w-0 rounded-lg border bg-card transition-colors',
        sizeClasses[size],
        selected ? 'border-primary ring-2 ring-primary' : 'border-border hover:border-muted-foreground/50',
        type === 'virtual' ? 'border-dashed' : '',
        onSelect ? 'cursor-pointer' : '',
      ].join(' ')}
      data-frame-id={frame.id}
    >
      <button
        type="button"
        onClick={() => onSelect?.(frame.id)}
        onDoubleClick={() => onOpenEditor?.(frame.id)}
        aria-pressed={selected}
        aria-label={`Select ${frame.name}`}
        className="block min-h-10 w-full min-w-0 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div className={cn('flex items-start gap-3', compact && 'gap-2')}>
          <div
            className={[
              'flex w-full shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-muted',
              aspect,
              previewClasses[size],
              type === 'virtual' ? 'border-dashed' : '',
            ].join(' ')}
            aria-hidden="true"
          >
            {frame.output ? (
              <div className="flex flex-col items-center gap-0.5 text-muted-foreground">
                <MonitorPlay className="size-4" />
                <span className="text-[9px] font-medium">Preview</span>
              </div>
            ) : (
              <Monitor className="size-4 text-muted-foreground" />
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={compact ? 'truncate text-[13px] font-semibold text-foreground' : 'truncate text-sm font-semibold text-foreground'}>{frame.name}</span>
              {selected && (
                <Badge variant="default" className="text-[10px]">
                  Selected
                </Badge>
              )}
            </div>

            <p className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">{frame.id}</p>
            <p className={cn('text-xs text-muted-foreground', compact ? 'mt-0.5' : 'mt-1')}>
              {frame.resolutionWidth} × {frame.resolutionHeight}
            </p>

            <div className={cn('mt-2 flex flex-wrap items-center gap-1', compact && 'mt-1')}>
              <Badge variant="secondary" className={`text-[10px] ${TYPE_COLOR[type]}`}>
                {typeLabel}
              </Badge>
              <StatusBadge tone={status.tone} dot>
                {status.label}
              </StatusBadge>
              {frame.layoutName && (
                <Badge variant="outline" className="max-w-full truncate text-[10px]">
                  {frame.layoutName}
                </Badge>
              )}
            </div>

            {frame.wall && (
              <p className={cn('mt-1.5 text-[10px] text-muted-foreground', compact && 'mt-1')}>
                {frame.wall.name} · R{frame.wall.row} C{frame.wall.col}
              </p>
            )}

            {showOutputLine && line && <p className={cn('mt-1.5 line-clamp-2 text-[10px] text-muted-foreground', compact && 'mt-1')}>{line}</p>}
          </div>
        </div>
      </button>

      {telemetry ? (
        <div className={cn('mt-2 min-w-0 space-y-1 text-[10px] leading-snug text-muted-foreground', compact && 'mt-1 space-y-0.5')}>
          {telemetry}
        </div>
      ) : null}

      {actions ? (
        <div
          role="group"
          aria-label={`${frame.name} actions`}
          className={cn(
            'mt-3 flex flex-wrap items-center justify-end gap-1.5 border-t border-border pt-2',
            compact && 'mt-1 gap-1 pt-0.5',
          )}
        >
          {actions}
        </div>
      ) : null}

      {showDetailsButton && onViewDetails && (
        <div className="mt-3 flex justify-end border-t border-border pt-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-10 gap-1.5 text-xs"
            onClick={() => onViewDetails(frame.id)}
          >
            View details
            <ExternalLink className="size-3.5" aria-hidden />
          </Button>
        </div>
      )}
    </article>
  )
}
