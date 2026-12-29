import { eq } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { getTables } from '@/lib/db/tables'
import { getCanvasState } from '@/lib/canvas/state-store'
import { getLocalEnrollmentSummary } from '@/lib/frame-enrollment'
import { computeUsagePct, type FleetFrameSummary, type InstanceCommandRecord, type InstanceDashboardData, type InstanceTelemetryPayload } from '@/lib/console/telemetry-types'
import { listInstanceCommands, recoverStaleCommands } from '@/lib/console/commands-service'
import { collectFrameTelemetry } from '@/lib/kiosk/telemetry'
import { conflictCount } from '@/lib/sync/queue'
import { remoteEntityId } from '@/lib/sync/ids'
import { localFrameId } from './id'

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

async function localFrameRow() {
  const { frameDocuments } = getTables()
  const [row] = await getDb().select().from(frameDocuments)
    .where(eq(frameDocuments.identifier, 'home'))
    .limit(1)
  return row ?? null
}

function latestUpdateCheck(commands: InstanceCommandRecord[]): { updateAvailable?: boolean; latestVersion?: string } {
  const completed = commands.find((command) =>
    command.action === 'app_update_check' &&
    command.status === 'completed' &&
    command.result?.data,
  )
  if (!completed || !completed.result?.data) return {}
  const data = completed.result.data
  return {
    updateAvailable: typeof data.updateAvailable === 'boolean' ? data.updateAvailable : undefined,
    latestVersion: typeof data.latestVersion === 'string' ? data.latestVersion : undefined,
  }
}

export async function buildLocalFleetSummary(): Promise<FleetFrameSummary> {
  const instanceId = localFrameId()
  const [telemetry, frame, commands] = await Promise.all([
    collectFrameTelemetry(),
    localFrameRow(),
    listInstanceCommands(instanceId, 25),
  ])
  const update = latestUpdateCheck(commands)
  const now = new Date().toISOString()
  return {
    id: instanceId,
    name: 'This frame',
    connectionState: 'online',
    lastSeenAt: now,
    createdAt: toIso(frame?.createdAt),
    revision: frame?.revision ?? null,
    resolutionWidth: frame?.resolutionWidth ?? null,
    resolutionHeight: frame?.resolutionHeight ?? null,
    appStatus: telemetry.appStatus,
    systemStatus: telemetry.systemStatus,
    appVersion: telemetry.appVersion ?? null,
    updateAvailable: update.updateAvailable ?? false,
    latestVersion: update.latestVersion ?? null,
    uptimeSeconds: telemetry.uptimeSeconds,
    cpuUsagePct: telemetry.cpuUsagePct ?? null,
    memoryUsagePct: computeUsagePct(telemetry.memoryUsedBytes, telemetry.memoryTotalBytes),
    storageUsagePct: computeUsagePct(telemetry.storageUsedBytes, telemetry.storageTotalBytes),
  }
}

export async function buildLocalDashboard(): Promise<InstanceDashboardData> {
  const instanceId = localFrameId()
  await recoverStaleCommands(instanceId)
  const [telemetry, frame, canvas, conflicts, commands, enrollment] = await Promise.all([
    collectFrameTelemetry(),
    localFrameRow(),
    getCanvasState(remoteEntityId('home')),
    conflictCount(),
    listInstanceCommands(instanceId, 25),
    Promise.resolve(getLocalEnrollmentSummary()),
  ])
  const update = latestUpdateCheck(commands)
  const now = new Date().toISOString()
  const telemetryPayload: InstanceTelemetryPayload = {
    ...telemetry,
    updateAvailable: update.updateAvailable ?? telemetry.updateAvailable ?? false,
    latestVersion: update.latestVersion ?? telemetry.latestVersion ?? null,
    details: {
      ...(telemetry.details ?? {}),
      ...(enrollment?.endpointOrigin ? { consoleEndpoint: enrollment.endpointOrigin } : {}),
    } as InstanceTelemetryPayload['details'],
  }
  return {
    instance: {
      id: instanceId,
      createdAt: toIso(frame?.createdAt),
      lastSeenAt: now,
      connectionState: 'online',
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
    telemetry: {
      ...telemetryPayload,
      reportedAt: telemetryPayload.reportedAt ?? now,
      updatedAt: now,
    },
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
    openConflictsCount: conflicts,
    recentCommands: commands,
  }
}
