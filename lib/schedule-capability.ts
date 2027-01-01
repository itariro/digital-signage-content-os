import { inArray } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { getTables } from '@/lib/db/tables'
import { remoteEntityId } from '@/lib/sync/ids'
import { compareVersions, hasComparableVersion } from '@/lib/semver'

/** Older kiosks ignore rule start/end dates, so the console blocks publishing them there. */
export const DATE_RULES_MIN_VERSION = '0.13.1'

type ScheduleWithRules = {
  rules?: Array<{ startDate?: string | null; endDate?: string | null }>
} | null | undefined

export function scheduleHasDateRules(schedule: ScheduleWithRules): boolean {
  return Boolean(
    schedule?.rules?.some((rule) =>
      Boolean(rule.startDate?.trim() || rule.endDate?.trim()),
    ),
  )
}

export async function scheduleVersionError(
  frameId: string | null | undefined,
  schedule: ScheduleWithRules,
): Promise<string | null> {
  if (!scheduleHasDateRules(schedule)) return null
  const target = frameId?.trim() || 'home'
  const ids = Array.from(new Set([target, remoteEntityId(target)]))
  const table = getTables().instanceTelemetry
  const rows = await getDb()
    .select({ appVersion: table.appVersion })
    .from(table)
    .where(inArray(table.instanceId, ids))
  for (const row of rows) {
    const version = row.appVersion?.trim()
    if (version && hasComparableVersion(version) && compareVersions(version, DATE_RULES_MIN_VERSION) < 0) {
      return `Date-specific schedules need frame v${DATE_RULES_MIN_VERSION} or newer (this frame reports v${version})`
    }
  }
  return null
}
