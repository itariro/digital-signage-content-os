import { z } from 'zod'

export const INSTANCE_ACTIONS = [
  'sync_now',
  'app_diagnostics',
  'app_restart',
  'app_update_check',
  'app_update_apply',
  'app_update_rollback',
  'device_reboot',
  'display_reload',
  'db_checkpoint',
  'clear_sync_errors',
  'fetch_logs',
] as const

export type InstanceAction = (typeof INSTANCE_ACTIONS)[number]

export type InstanceCommandStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled'
export type InstanceConnectionState = 'online' | 'stale' | 'offline' | 'never_seen'
export type SystemHealthStatus = 'healthy' | 'warning' | 'critical' | 'unknown'
export type AppHealthStatus = 'healthy' | 'degraded' | 'failed' | 'unknown'

export const healthCheckSchema = z.object({
  name: z.string(),
  ok: z.boolean(),
  critical: z.boolean(),
  detail: z.string(),
})

export type TelemetryHealthCheck = z.infer<typeof healthCheckSchema>

export const telemetryPayloadSchema = z.object({
  reportedAt: z.string().datetime().optional(),
  uptimeSeconds: z.number().min(0),
  appUptimeSeconds: z.number().min(0),
  appStatus: z.enum(['healthy', 'degraded', 'failed', 'unknown']),
  systemStatus: z.enum(['healthy', 'warning', 'critical', 'unknown']),
  cpuUsagePct: z.number().min(0).max(100).nullable().optional(),
  loadAvg1m: z.number().min(0).nullable().optional(),
  loadAvg5m: z.number().min(0).nullable().optional(),
  loadAvg15m: z.number().min(0).nullable().optional(),
  cpuCores: z.number().int().min(1).nullable().optional(),
  memoryTotalBytes: z.number().min(0).nullable().optional(),
  memoryUsedBytes: z.number().min(0).nullable().optional(),
  memoryRssBytes: z.number().min(0).nullable().optional(),
  storageTotalBytes: z.number().min(0).nullable().optional(),
  storageUsedBytes: z.number().min(0).nullable().optional(),
  storageFreeBytes: z.number().min(0).nullable().optional(),
  appVersion: z.string().max(64).nullable().optional(),
  installerVersion: z.string().max(64).nullable().optional(),
  nodeVersion: z.string().max(64).nullable().optional(),
  nextVersion: z.string().max(64).nullable().optional(),
  osName: z.string().max(128).nullable().optional(),
  osArch: z.string().max(32).nullable().optional(),
  hostname: z.string().max(128).nullable().optional(),
  syncStatus: z.string().max(32).nullable().optional(),
  lastSyncAt: z.string().nullable().optional(),
  syncError: z.string().max(512).nullable().optional(),
  syncQueueDepth: z.number().int().min(0).nullable().optional(),
  syncConflictCount: z.number().int().min(0).nullable().optional(),
  updateAvailable: z.boolean().optional(),
  latestVersion: z.string().max(64).nullable().optional(),
  updateChannel: z.string().max(32).nullable().optional(),
  details: z.object({
    capabilities: z.array(z.string().max(64)).max(32).optional(),
    cpuModel: z.string().optional(),
    heapUsedBytes: z.number().optional(),
    syncEnabled: z.boolean().optional(),
    syncIntervalMinutes: z.number().optional(),
    syncFailedCount: z.number().optional(),
    lastBackup: z.string().nullable().optional(),
    healthChecks: z.array(healthCheckSchema).optional(),
    dependencies: z.record(z.string(), z.string()).optional(),
  }).passthrough().optional(),
})

export type InstanceTelemetryPayload = z.infer<typeof telemetryPayloadSchema>

export const commandActionSchema = z.object({
  action: z.enum(INSTANCE_ACTIONS),
  payload: z.record(z.string(), z.unknown()).optional(),
})

export const commandResultSchema = z.object({
  status: z.enum(['running', 'completed', 'failed']),
  result: z.object({
    ok: z.boolean(),
    summary: z.string(),
    stdout: z.string().optional(),
    stderr: z.string().optional(),
    data: z.record(z.string(), z.unknown()).optional(),
  }).optional(),
  error: z.string().max(2000).optional(),
})

export const commandDeliverySchema = z.object({
  commands: z.array(z.object({
    id: z.string().min(1),
    dispatchedAt: z.string().datetime(),
  })).min(1).max(10),
})

export interface InstanceCommandRecord {
  id: string
  instanceId: string
  action: InstanceAction
  payload: Record<string, unknown> | null
  status: InstanceCommandStatus
  createdBy: string
  createdAt: string
  dispatchedAt: string | null
  deliveredAt: string | null
  completedAt: string | null
  result: {
    ok: boolean
    summary: string
    stdout?: string
    stderr?: string
    data?: Record<string, unknown>
  } | null
  error: string | null
}

export interface FleetFrameSummary {
  id: string
  name: string
  connectionState: InstanceConnectionState
  lastSeenAt: string | null
  createdAt: string | null
  revision: number | null
  resolutionWidth: number | null
  resolutionHeight: number | null
  appStatus: AppHealthStatus
  systemStatus: SystemHealthStatus
  appVersion: string | null
  updateAvailable: boolean
  latestVersion: string | null
  uptimeSeconds: number | null
  cpuUsagePct: number | null
  memoryUsagePct: number | null
  storageUsagePct: number | null
}

export interface InstanceDashboardData {
  instance: {
    id: string
    createdAt: string | null
    lastSeenAt: string | null
    connectionState: InstanceConnectionState
  }
  frame: {
    identifier: string
    name: string
    revision: number | null
    updatedAt: string | null
    resolutionWidth: number
    resolutionHeight: number
    screenWidthMm: number | null
    screenHeightMm: number | null
  } | null
  telemetry: (InstanceTelemetryPayload & { reportedAt: string; updatedAt: string }) | null
  canvas: {
    revision: number
    reportedRevision: number | null
    viewportW: number | null
    viewportH: number | null
    fpsAvg: number | null
    reportedAt: string | null
  } | null
  openConflictsCount: number
  recentCommands: InstanceCommandRecord[]
}

/** Telemetry rides the frame's sync cycle, so the report interval is its heartbeat. */
export function reportIntervalMinutes(details?: { syncIntervalMinutes?: number } | null): number {
  const value = details?.syncIntervalMinutes
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 15
  return Math.min(60, value)
}

export function classifyConnectionState(
  lastSeenAt: Date | string | null | undefined,
  nowMs = Date.now(),
  intervalMinutes = 15,
): InstanceConnectionState {
  if (!lastSeenAt) return 'never_seen'
  const ts = typeof lastSeenAt === 'string' ? Date.parse(lastSeenAt) : lastSeenAt.getTime()
  if (!Number.isFinite(ts)) return 'never_seen'
  const intervalMs = Math.max(1, intervalMinutes) * 60 * 1000
  const ageMs = Math.max(0, nowMs - ts)
  // A report can arrive just after a full interval plus scheduling jitter.
  if (ageMs <= intervalMs + 2 * 60 * 1000) return 'online'
  if (ageMs <= 2 * intervalMs + 2 * 60 * 1000) return 'stale'
  return 'offline'
}

export function computeUsagePct(used: number | null | undefined, total: number | null | undefined): number | null {
  if (used == null || total == null || total <= 0) return null
  return Math.round(Math.min(100, Math.max(0, (used / total) * 100)) * 10) / 10
}
