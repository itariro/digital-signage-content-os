import { and, count, desc, eq } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { getTables } from '@/lib/db/tables'
import {
  classifyConnectionState,
  computeUsagePct,
  reportIntervalMinutes,
  type AppHealthStatus,
  type FleetFrameSummary,
  type InstanceDashboardData,
  type InstanceTelemetryPayload,
  type SystemHealthStatus,
} from './telemetry-types'
import { listInstanceCommands } from './commands-service'

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null
  const d = value instanceof Date ? value : new Date(value)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

export async function upsertInstanceTelemetry(instanceId: string, payload: InstanceTelemetryPayload): Promise<void> {
  const db = getDb()
  const tables = getTables()
  const now = new Date()
  const reportedAt = payload.reportedAt ? new Date(payload.reportedAt) : now
  const safeReportedAt = Number.isNaN(reportedAt.getTime()) ? now : reportedAt
  const lastSyncAt = payload.lastSyncAt ? new Date(payload.lastSyncAt) : null
  const safeLastSyncAt = lastSyncAt && !Number.isNaN(lastSyncAt.getTime()) ? lastSyncAt : null

  const [existing] = await db.select({
    appVersion: tables.instanceTelemetry.appVersion,
    installerVersion: tables.instanceTelemetry.installerVersion,
    updateAvailable: tables.instanceTelemetry.updateAvailable,
    latestVersion: tables.instanceTelemetry.latestVersion,
  })
    .from(tables.instanceTelemetry)
    .where(eq(tables.instanceTelemetry.instanceId, instanceId))
    .limit(1)

  // A frame's routine telemetry does not know the remote release found by
  // app_update_check. Never let its null/false defaults erase that result;
  // only a fresh check or a version change owns these two fields.
  const hasRemoteCheck = typeof payload.latestVersion === 'string' && payload.latestVersion.length > 0
  const versionChanged = Boolean(
    existing && (
      (existing.appVersion && payload.appVersion && existing.appVersion !== payload.appVersion)
      || (existing.installerVersion && payload.installerVersion && existing.installerVersion !== payload.installerVersion)
    ),
  )
  const updateAvailable = hasRemoteCheck
    ? Boolean(payload.updateAvailable)
    : versionChanged ? false : Boolean(existing?.updateAvailable)
  const latestVersion = hasRemoteCheck
    ? payload.latestVersion
    : versionChanged ? null : existing?.latestVersion ?? null

  await db.update(tables.instances)
    .set({ lastSeenAt: now })
    .where(eq(tables.instances.id, instanceId))

  await db.insert(tables.instanceTelemetry)
    .values({
      instanceId,
      reportedAt: safeReportedAt,
      uptimeSeconds: Math.max(0, Math.floor(payload.uptimeSeconds)),
      appUptimeSeconds: Math.max(0, Math.floor(payload.appUptimeSeconds)),
      appStatus: payload.appStatus,
      systemStatus: payload.systemStatus,
      cpuUsagePct: payload.cpuUsagePct ?? null,
      loadAvg1m: payload.loadAvg1m ?? null,
      loadAvg5m: payload.loadAvg5m ?? null,
      loadAvg15m: payload.loadAvg15m ?? null,
      cpuCores: payload.cpuCores ?? null,
      memoryTotalBytes: payload.memoryTotalBytes ?? null,
      memoryUsedBytes: payload.memoryUsedBytes ?? null,
      memoryRssBytes: payload.memoryRssBytes ?? null,
      storageTotalBytes: payload.storageTotalBytes ?? null,
      storageUsedBytes: payload.storageUsedBytes ?? null,
      storageFreeBytes: payload.storageFreeBytes ?? null,
      appVersion: payload.appVersion ?? null,
      installerVersion: payload.installerVersion ?? null,
      nodeVersion: payload.nodeVersion ?? null,
      nextVersion: payload.nextVersion ?? null,
      osName: payload.osName ?? null,
      osArch: payload.osArch ?? null,
      hostname: payload.hostname ?? null,
      syncStatus: payload.syncStatus ?? null,
      lastSyncAt: safeLastSyncAt,
      syncError: payload.syncError ?? null,
      syncQueueDepth: payload.syncQueueDepth ?? null,
      syncConflictCount: payload.syncConflictCount ?? null,
      updateAvailable,
      latestVersion,
      updateChannel: payload.updateChannel ?? null,
      details: payload.details ?? null,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: tables.instanceTelemetry.instanceId,
      set: {
        reportedAt: safeReportedAt,
        uptimeSeconds: Math.max(0, Math.floor(payload.uptimeSeconds)),
        appUptimeSeconds: Math.max(0, Math.floor(payload.appUptimeSeconds)),
        appStatus: payload.appStatus,
        systemStatus: payload.systemStatus,
        cpuUsagePct: payload.cpuUsagePct ?? null,
        loadAvg1m: payload.loadAvg1m ?? null,
        loadAvg5m: payload.loadAvg5m ?? null,
        loadAvg15m: payload.loadAvg15m ?? null,
        cpuCores: payload.cpuCores ?? null,
        memoryTotalBytes: payload.memoryTotalBytes ?? null,
        memoryUsedBytes: payload.memoryUsedBytes ?? null,
        memoryRssBytes: payload.memoryRssBytes ?? null,
        storageTotalBytes: payload.storageTotalBytes ?? null,
        storageUsedBytes: payload.storageUsedBytes ?? null,
        storageFreeBytes: payload.storageFreeBytes ?? null,
        appVersion: payload.appVersion ?? null,
        installerVersion: payload.installerVersion ?? null,
        nodeVersion: payload.nodeVersion ?? null,
        nextVersion: payload.nextVersion ?? null,
        osName: payload.osName ?? null,
        osArch: payload.osArch ?? null,
        hostname: payload.hostname ?? null,
        syncStatus: payload.syncStatus ?? null,
        lastSyncAt: safeLastSyncAt,
        syncError: payload.syncError ?? null,
        syncQueueDepth: payload.syncQueueDepth ?? null,
        syncConflictCount: payload.syncConflictCount ?? null,
        updateAvailable,
        latestVersion,
        updateChannel: payload.updateChannel ?? null,
        details: payload.details ?? null,
        updatedAt: now,
      },
    })
}

export async function listEnrolledFrameSummaries(): Promise<FleetFrameSummary[]> {
  const db = getDb()
  const tables = getTables()
  const [instances, frames, telemetries] = await Promise.all([
    db.select({
      id: tables.instances.id,
      lastSeenAt: tables.instances.lastSeenAt,
      createdAt: tables.instances.createdAt,
    }).from(tables.instances).orderBy(desc(tables.instances.createdAt)),
    db.select({
      identifier: tables.frameDocuments.identifier,
      name: tables.frameDocuments.name,
      revision: tables.frameDocuments.revision,
      resolutionWidth: tables.frameDocuments.resolutionWidth,
      resolutionHeight: tables.frameDocuments.resolutionHeight,
    }).from(tables.frameDocuments),
    db.select({
      instanceId: tables.instanceTelemetry.instanceId,
      appStatus: tables.instanceTelemetry.appStatus,
      systemStatus: tables.instanceTelemetry.systemStatus,
      appVersion: tables.instanceTelemetry.appVersion,
      updateAvailable: tables.instanceTelemetry.updateAvailable,
      latestVersion: tables.instanceTelemetry.latestVersion,
      uptimeSeconds: tables.instanceTelemetry.uptimeSeconds,
      cpuUsagePct: tables.instanceTelemetry.cpuUsagePct,
      memoryUsedBytes: tables.instanceTelemetry.memoryUsedBytes,
      memoryTotalBytes: tables.instanceTelemetry.memoryTotalBytes,
      storageUsedBytes: tables.instanceTelemetry.storageUsedBytes,
      storageTotalBytes: tables.instanceTelemetry.storageTotalBytes,
      details: tables.instanceTelemetry.details,
    }).from(tables.instanceTelemetry),
  ])

  const frameMap = new Map(frames.map((f) => [f.identifier, f]))
  const telMap = new Map(telemetries.map((t) => [t.instanceId, t]))

  return instances.map((inst) => {
    const f = frameMap.get(inst.id)
    const t = telMap.get(inst.id)
    const lastSeenAt = toIso(inst.lastSeenAt)
    return {
      id: inst.id,
      name: f?.name || inst.id,
      connectionState: classifyConnectionState(
        inst.lastSeenAt,
        Date.now(),
        reportIntervalMinutes((t?.details ?? null) as { syncIntervalMinutes?: number } | null),
      ),
      lastSeenAt,
      createdAt: toIso(inst.createdAt),
      revision: f?.revision ?? null,
      resolutionWidth: f?.resolutionWidth ?? null,
      resolutionHeight: f?.resolutionHeight ?? null,
      appStatus: (t?.appStatus as AppHealthStatus) ?? 'unknown',
      systemStatus: (t?.systemStatus as SystemHealthStatus) ?? 'unknown',
      appVersion: t?.appVersion ?? null,
      updateAvailable: Boolean(t?.updateAvailable),
      latestVersion: t?.latestVersion ?? null,
      uptimeSeconds: t?.uptimeSeconds ?? null,
      cpuUsagePct: t?.cpuUsagePct ?? null,
      memoryUsagePct: computeUsagePct(t?.memoryUsedBytes, t?.memoryTotalBytes),
      storageUsagePct: computeUsagePct(t?.storageUsedBytes, t?.storageTotalBytes),
    }
  })
}

export async function getInstanceDashboard(instanceId: string): Promise<InstanceDashboardData | null> {
  const db = getDb()
  const tables = getTables()

  const [inst] = await db.select().from(tables.instances).where(eq(tables.instances.id, instanceId)).limit(1)
  if (!inst) return null

  const [[frame], [tel], [canvas], [conflictCount], recentCommands] = await Promise.all([
    db.select().from(tables.frameDocuments).where(eq(tables.frameDocuments.identifier, instanceId)).limit(1),
    db.select().from(tables.instanceTelemetry).where(eq(tables.instanceTelemetry.instanceId, instanceId)).limit(1),
    db.select().from(tables.canvasState).where(eq(tables.canvasState.instanceId, instanceId)).limit(1),
    db.select({ value: count() })
      .from(tables.syncConflicts)
      .where(and(eq(tables.syncConflicts.instanceId, instanceId), eq(tables.syncConflicts.status, 'open'))),
    listInstanceCommands(instanceId, 25),
  ])

  return {
    instance: {
      id: inst.id,
      createdAt: toIso(inst.createdAt),
      lastSeenAt: toIso(inst.lastSeenAt),
      connectionState: classifyConnectionState(
        inst.lastSeenAt,
        Date.now(),
        reportIntervalMinutes((tel?.details ?? null) as { syncIntervalMinutes?: number } | null),
      ),
    },
    frame: frame
      ? {
          identifier: frame.identifier,
          name: frame.name,
          revision: frame.revision ?? null,
          updatedAt: toIso(frame.updatedAt),
          resolutionWidth: frame.resolutionWidth,
          resolutionHeight: frame.resolutionHeight,
          screenWidthMm: frame.screenWidthMm ?? null,
          screenHeightMm: frame.screenHeightMm ?? null,
        }
      : null,
    telemetry: tel
      ? {
          reportedAt: toIso(tel.reportedAt) ?? new Date().toISOString(),
          updatedAt: toIso(tel.updatedAt) ?? new Date().toISOString(),
          uptimeSeconds: tel.uptimeSeconds,
          appUptimeSeconds: tel.appUptimeSeconds,
          appStatus: (tel.appStatus as AppHealthStatus) ?? 'unknown',
          systemStatus: (tel.systemStatus as SystemHealthStatus) ?? 'unknown',
          cpuUsagePct: tel.cpuUsagePct ?? null,
          loadAvg1m: tel.loadAvg1m ?? null,
          loadAvg5m: tel.loadAvg5m ?? null,
          loadAvg15m: tel.loadAvg15m ?? null,
          cpuCores: tel.cpuCores ?? null,
          memoryTotalBytes: tel.memoryTotalBytes ?? null,
          memoryUsedBytes: tel.memoryUsedBytes ?? null,
          memoryRssBytes: tel.memoryRssBytes ?? null,
          storageTotalBytes: tel.storageTotalBytes ?? null,
          storageUsedBytes: tel.storageUsedBytes ?? null,
          storageFreeBytes: tel.storageFreeBytes ?? null,
          appVersion: tel.appVersion ?? null,
          installerVersion: tel.installerVersion ?? null,
          nodeVersion: tel.nodeVersion ?? null,
          nextVersion: tel.nextVersion ?? null,
          osName: tel.osName ?? null,
          osArch: tel.osArch ?? null,
          hostname: tel.hostname ?? null,
          syncStatus: tel.syncStatus ?? null,
          lastSyncAt: toIso(tel.lastSyncAt),
          syncError: tel.syncError ?? null,
          syncQueueDepth: tel.syncQueueDepth ?? null,
          syncConflictCount: tel.syncConflictCount ?? null,
          updateAvailable: Boolean(tel.updateAvailable),
          latestVersion: tel.latestVersion ?? null,
          updateChannel: tel.updateChannel ?? null,
          details: (tel.details as InstanceTelemetryPayload['details']) ?? undefined,
        }
      : null,
    canvas: canvas
      ? {
          revision: canvas.revision,
          reportedRevision: canvas.reportedRevision ?? null,
          viewportW: canvas.viewportW ?? null,
          viewportH: canvas.viewportH ?? null,
          fpsAvg: canvas.fpsAvg ?? null,
          reportedAt: toIso(canvas.reportedAt),
        }
      : null,
    openConflictsCount: Number(conflictCount?.value ?? 0),
    recentCommands,
  }
}
