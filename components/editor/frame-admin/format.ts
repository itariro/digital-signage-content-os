import type {
  AppHealthStatus,
  InstanceAction,
  InstanceCommandRecord,
  InstanceCommandStatus,
  InstanceConnectionState,
  SystemHealthStatus,
} from '@/lib/console/telemetry-types'

export type StatusTone = 'success' | 'warning' | 'danger' | 'neutral' | 'info'

export type DispatchState = Partial<Record<InstanceAction, 'sending' | 'done' | 'error'>>

export const CONNECTION_STATE: Record<InstanceConnectionState, { label: string; tone: StatusTone }> = {
  online: { label: 'Online', tone: 'success' },
  stale: { label: 'Stale', tone: 'warning' },
  offline: { label: 'Offline', tone: 'danger' },
  never_seen: { label: 'Never seen', tone: 'neutral' },
}

export function appHealthStatus(status: AppHealthStatus): { label: string; tone: StatusTone } {
  switch (status) {
    case 'healthy':
      return { label: 'Healthy', tone: 'success' }
    case 'degraded':
      return { label: 'Degraded', tone: 'warning' }
    case 'failed':
      return { label: 'Failed', tone: 'danger' }
    default:
      return { label: 'Unknown', tone: 'neutral' }
  }
}

export function systemHealthStatus(status: SystemHealthStatus): { label: string; tone: StatusTone } {
  switch (status) {
    case 'healthy':
      return { label: 'Healthy', tone: 'success' }
    case 'warning':
      return { label: 'Warning', tone: 'warning' }
    case 'critical':
      return { label: 'Critical', tone: 'danger' }
    default:
      return { label: 'Unknown', tone: 'neutral' }
  }
}

export function metricTone(pct: number | null | undefined): StatusTone {
  if (pct == null || !Number.isFinite(pct)) return 'neutral'
  if (pct >= 90) return 'danger'
  if (pct >= 75) return 'warning'
  return 'info'
}

export const ACTION_LABELS: Record<InstanceAction, string> = {
  sync_now: 'Sync Now',
  app_diagnostics: 'Diagnostics',
  app_restart: 'Restart App',
  app_update_check: 'Check for Update',
  app_update_apply: 'Apply Update',
  app_update_rollback: 'Rollback Update',
  device_reboot: 'Reboot Device',
  display_reload: 'Reload Display',
  db_checkpoint: 'DB Checkpoint',
  clear_sync_errors: 'Clear Sync Errors',
  fetch_logs: 'Fetch Logs',
}

export function isCommandActive(status: InstanceCommandStatus): boolean {
  return status === 'pending' || status === 'running'
}

/** Matches cancelInstanceCommand: pending commands, or running ones not yet acknowledged. */
export function isCommandCancellable(command: Pick<InstanceCommandRecord, 'status' | 'deliveredAt'>): boolean {
  return command.status === 'pending' || (command.status === 'running' && command.deliveredAt === null)
}

export function formatUptime(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return '—'
  const total = Math.max(0, Math.floor(seconds))
  const d = Math.floor(total / 86400)
  const h = Math.floor((total % 86400) / 3600)
  const m = Math.floor((total % 3600) / 60)
  if (d > 0) return `${d}d ${h}h`
  if (h > 0) return `${h}h ${m}m`
  return `${m}m`
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes)) return '—'
  if (bytes >= 1_073_741_824) return `${(bytes / 1_073_741_824).toFixed(1)} GB`
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(bytes >= 104_857_600 ? 0 : 1)} MB`
  return `${Math.max(0, Math.round(bytes / 1024))} KB`
}

export function formatPercent(pct: number | null | undefined): string {
  if (pct == null || !Number.isFinite(pct)) return '—'
  return Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(1)}%`
}

export function formatRelative(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'never'
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return 'at an unknown time'
  const ms = Math.max(0, now - ts)
  if (ms < 60_000) return `${Math.max(1, Math.round(ms / 1000))}s ago`
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)}m ago`
  if (ms < 86_400_000) return `${Math.round(ms / 3_600_000)}h ago`
  return new Date(ts).toLocaleDateString()
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Not available'
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return 'Not available'
  return new Date(ts).toLocaleString()
}

export function formatShortDateTime(ms: number): string {
  if (!Number.isFinite(ms)) return 'Not available'
  return new Date(ms).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function commandDetailText(cmd: InstanceCommandRecord): string {
  if (cmd.result?.summary) return cmd.result.summary
  if (cmd.error) return cmd.error
  switch (cmd.status) {
    case 'pending':
      return 'Queued — waiting for the frame to pick it up'
    case 'running':
      return cmd.deliveredAt ? 'Running on the frame' : 'Claimed by the frame, awaiting acknowledgement'
    case 'cancelled':
      return 'Cancelled before delivery'
    default:
      return 'No result details reported'
  }
}
