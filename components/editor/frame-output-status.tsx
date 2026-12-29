'use client'

import type { FrameOutputSummary, LocalFrameEnrollmentSummary } from '@/lib/frame-output'
import { StatusBadge } from './frame-admin/status-badge'
import { EditorButton } from './controls'
import { endpointHost, outputSourceText, syncStatusText } from './frame-output-format'

export { outputSourceText } from './frame-output-format'

export function FrameOutputStatus({
  enrollment,
  output,
  nowMs,
  canvasNowMs,
  canvasError,
  loading = false,
  liveOutputActive = false,
  editingLocal = false,
  onToggleLocalEditor,
}: {
  enrollment: LocalFrameEnrollmentSummary | null
  output: FrameOutputSummary | null
  nowMs: number
  canvasNowMs?: number
  canvasError?: string | null
  loading?: boolean
  liveOutputActive?: boolean
  editingLocal?: boolean
  onToggleLocalEditor?: () => void
}) {
  if (!enrollment && !canvasError && !loading && (!output || output.mode === 'local')) return null
  const source = loading ? 'Checking live output...' : outputSourceText(output, nowMs, canvasNowMs)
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
          <span className="text-muted-foreground">{syncStatusText(enrollment, nowMs)}</span>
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
