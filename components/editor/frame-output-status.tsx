'use client'

import type { FrameOutputSummary, LocalFrameEnrollmentSummary } from '@/lib/frame-output'
import { formatRelative } from './frame-admin/format'
import { StatusBadge } from './frame-admin/status-badge'
import { EditorButton } from './controls'

function formatCountdown(ms: number): string {
  const seconds = Math.max(1, Math.ceil(ms / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  return `${hours}h`
}

function endpointHost(endpointOrigin: string): string {
  try {
    return new URL(endpointOrigin).host
  } catch {
    return endpointOrigin
  }
}

function syncText(enrollment: LocalFrameEnrollmentSummary, nowMs: number): string {
  if (!enrollment.syncEnabled) return 'Sync paused'
  if (enrollment.running) return 'Syncing'
  if (enrollment.lastError) return enrollment.lastError
  if (!enrollment.paired) return 'Sync not configured'
  if (enrollment.lastSyncAt) return `Synced ${formatRelative(enrollment.lastSyncAt, nowMs)}`
  return 'Waiting for first sync'
}

export function outputSourceText(output: FrameOutputSummary | null, nowMs: number): string | null {
  if (!output) return null
  if (output.mode === 'local') {
    const layout = output.layoutName ?? 'Untitled layout'
    return `Screen: local layout ${layout}${output.albumName ? `, album ${output.albumName}` : ''}`
  }
  if (output.mode === 'canvas') {
    const slot = output.marker != null ? `, slot ${output.marker} of ${output.count ?? output.marker}` : ''
    return `Screen: canvas ${output.canvasName ?? 'Canvas'}${output.albumName ? `, album ${output.albumName}` : ''}${slot}`
  }
  if (output.mode === 'scheduled') {
    const starts = output.effectiveAt != null ? ` starts in ${formatCountdown(output.effectiveAt - nowMs)}` : ' is scheduled'
    return `Canvas ${output.canvasName ?? 'Canvas'}${starts}; screen still shows ${output.layoutName ?? 'the local layout'}`
  }
  const slot = output.marker != null ? `, slot ${output.marker} of ${output.count ?? output.marker}` : ''
  return `Identifying canvas ${output.canvasName ?? 'Canvas'}${slot}`
}

export function FrameOutputStatus({
  enrollment,
  output,
  nowMs,
  canvasError,
  loading = false,
  liveOutputActive = false,
  editingLocal = false,
  onToggleLocalEditor,
}: {
  enrollment: LocalFrameEnrollmentSummary | null
  output: FrameOutputSummary | null
  nowMs: number
  canvasError?: string | null
  loading?: boolean
  liveOutputActive?: boolean
  editingLocal?: boolean
  onToggleLocalEditor?: () => void
}) {
  if (!enrollment && !canvasError && !loading && (!output || output.mode === 'local')) return null
  const source = loading ? 'Checking live output...' : outputSourceText(output, nowMs)
  const enrollmentTone = enrollment?.syncEnabled === false || enrollment?.lastError ? 'warning' : 'info'
  const sourceTone = canvasError ? 'danger' : liveOutputActive ? 'warning' : 'neutral'

  return (
    <section aria-label="Frame output status" className="flex max-w-2xl flex-col gap-1.5 rounded-lg border border-border bg-card/95 px-3 py-2 text-xs shadow-lg backdrop-blur">
      {enrollment ? (
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone={enrollmentTone} dot>Enrolled</StatusBadge>
          <span className="min-w-0 truncate text-foreground">
            Enrolled as {enrollment.instanceId}
            {enrollment.endpointOrigin ? ` at ${endpointHost(enrollment.endpointOrigin)}` : ''}
          </span>
          <span className="text-muted-foreground">{syncText(enrollment, nowMs)}</span>
        </div>
      ) : null}
      {canvasError ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
          <StatusBadge tone="danger" dot>Warning</StatusBadge>
          <span>Unable to confirm live output: {canvasError}</span>
        </div>
      ) : null}
      {source ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone={sourceTone} dot>Output</StatusBadge>
            <span role="status" className="text-foreground">{source}</span>
          </div>
          {onToggleLocalEditor ? (
            <EditorButton
              type="button"
              variant="secondary"
              className="h-7 px-2 text-xs"
              onClick={onToggleLocalEditor}
            >
              {liveOutputActive && !editingLocal ? 'Edit local layout' : 'Show live output'}
            </EditorButton>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
