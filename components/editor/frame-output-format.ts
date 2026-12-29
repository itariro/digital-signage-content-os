import type { FrameOutputSummary, LocalFrameEnrollmentSummary } from '@/lib/frame-output'
import { formatRelative } from './frame-admin/format'

export function formatCountdown(ms: number): string {
  const seconds = Math.max(1, Math.ceil(ms / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  return `${hours}h`
}

export function endpointHost(endpointOrigin: string): string {
  try {
    return new URL(endpointOrigin).host
  } catch {
    return endpointOrigin
  }
}

export function syncStatusText(enrollment: LocalFrameEnrollmentSummary, localNowMs: number): string {
  if (!enrollment.syncEnabled) return 'Sync paused'
  if (enrollment.running) return 'Syncing'
  if (enrollment.lastError) return enrollment.lastError
  if (!enrollment.paired) return 'Sync not configured'
  if (enrollment.lastSyncAt) return `Synced ${formatRelative(enrollment.lastSyncAt, localNowMs)}`
  return 'Waiting for first sync'
}

export function enrollmentSummaryLine(enrollment: LocalFrameEnrollmentSummary, localNowMs: number): string {
  return `Enrolled as ${enrollment.instanceId}${enrollment.endpointOrigin ? ` at ${endpointHost(enrollment.endpointOrigin)}` : ''} · ${syncStatusText(enrollment, localNowMs)}`
}

function slotDetail(output: FrameOutputSummary): string {
  return output.marker != null ? `slot ${output.marker} of ${output.count ?? output.marker}` : ''
}

function slotSuffix(output: FrameOutputSummary): string {
  const detail = slotDetail(output)
  return detail ? `, ${detail}` : ''
}

function scheduledScreenText(output: FrameOutputSummary): string {
  if (output.preRoll) {
    const slot = slotDetail(output)
    return `screen shows canvas background${slot ? `, ${slot}` : ''}`
  }
  return `screen still shows ${output.layoutName ?? 'the local layout'}`
}

export function outputSourceText(
  output: FrameOutputSummary | null,
  localNowMs: number,
  canvasNowMs = localNowMs,
): string | null {
  if (!output) return null
  if (output.mode === 'local') {
    const layout = output.layoutName ?? 'Untitled layout'
    return `Screen: local layout ${layout}${output.albumName ? `, album ${output.albumName}` : ''}`
  }
  if (output.mode === 'canvas') {
    const slot = slotSuffix(output)
    return `Screen: canvas ${output.canvasName ?? 'Canvas'}${output.albumName ? `, album ${output.albumName}` : ''}${slot}`
  }
  if (output.mode === 'scheduled') {
    const starts = output.effectiveAt != null
      ? ` starts in ${formatCountdown(output.effectiveAt - canvasNowMs)}`
      : ' is scheduled'
    return `Canvas ${output.canvasName ?? 'Canvas'}${starts}; ${scheduledScreenText(output)}`
  }
  return `Identifying canvas ${output.canvasName ?? 'Canvas'}${slotSuffix(output)}`
}

export function directoryOutputLine(output: FrameOutputSummary, canvasNowMs?: number): string {
  if (output.mode === 'local') return outputSourceText(output, canvasNowMs ?? 0) ?? ''
  if (output.mode === 'canvas' || output.mode === 'identify') {
    return outputSourceText(output, canvasNowMs ?? 0) ?? ''
  }
  const starts = canvasNowMs != null && output.effectiveAt != null
    ? ` starts in ${formatCountdown(output.effectiveAt - canvasNowMs)}`
    : ''
  return `Scheduled canvas ${output.canvasName ?? 'Canvas'}${output.albumName ? `, album ${output.albumName}` : ''}${slotSuffix(output)}${starts}; ${scheduledScreenText(output)}`
}
