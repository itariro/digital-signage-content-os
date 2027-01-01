import { inArray } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { getTables } from '@/lib/db/tables'

/** Explicit capabilities reported in kiosk telemetry details. */
export const CAPABILITY_CANVAS_64 = 'canvas-64'
export const CAPABILITY_CANVAS_GRID = 'canvas-grid'
export const CAPABILITY_SCHEDULE_DATES = 'schedule-dates'
export const KIOSK_CAPABILITIES = [CAPABILITY_CANVAS_64, CAPABILITY_CANVAS_GRID, CAPABILITY_SCHEDULE_DATES] as const

export type DeviceCapabilityInfo = {
  appVersion: string | null
  capabilities: Set<string>
}

function readCapabilities(details: unknown): Set<string> {
  if (!details || typeof details !== 'object' || Array.isArray(details)) return new Set()
  const value = (details as { capabilities?: unknown }).capabilities
  if (!Array.isArray(value)) return new Set()
  return new Set(value.filter((entry): entry is string => typeof entry === 'string'))
}

export async function deviceCapabilities(ids: Iterable<string>): Promise<Map<string, DeviceCapabilityInfo>> {
  const wanted = new Set(ids)
  const result = new Map<string, DeviceCapabilityInfo>()
  if (wanted.size === 0) return result
  const table = getTables().instanceTelemetry
  const rows = await getDb()
    .select({
      instanceId: table.instanceId,
      appVersion: table.appVersion,
      details: table.details,
    })
    .from(table)
    .where(inArray(table.instanceId, Array.from(wanted)))
  for (const row of rows) {
    if (!wanted.has(row.instanceId)) continue
    result.set(row.instanceId, {
      appVersion: typeof row.appVersion === 'string' ? row.appVersion : null,
      capabilities: readCapabilities(row.details),
    })
  }
  return result
}

export async function deviceSupportsCapability(
  instanceId: string,
  capability: string,
): Promise<boolean | null> {
  const info = (await deviceCapabilities([instanceId])).get(instanceId)
  if (!info) return null
  return info.capabilities.has(capability)
}
