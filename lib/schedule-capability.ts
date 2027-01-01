import { inArray } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { getTables } from '@/lib/db/tables'
import { remoteEntityId } from '@/lib/sync/ids'
import { CAPABILITY_SCHEDULE_DATES, deviceCapabilities } from '@/lib/device-capabilities'

/** Kiosks without the explicit capability ignore date bounds; the console blocks publishing them there. */
export const SCHEDULE_DATES_CAPABILITY = CAPABILITY_SCHEDULE_DATES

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
  const instances = getTables().instances
  const enrolled = await getDb()
    .select({ id: instances.id })
    .from(instances)
    .where(inArray(instances.id, ids))
  // Documents with no enrolled device are virtual frames (or the local kiosk)
  // and run the current app. Only enrolled physical kiosks need proof.
  if (enrolled.length === 0) return null
  const capabilities = await deviceCapabilities(enrolled.map((row) => row.id))
  for (const row of enrolled) {
    const info = capabilities.get(row.id)
    if (info?.capabilities.has(SCHEDULE_DATES_CAPABILITY)) continue
    const version = info?.appVersion
    return `Frame ${row.id} does not report the ${SCHEDULE_DATES_CAPABILITY} capability${
      version ? ` (reports v${version})` : ''
    }; update the kiosk before using date-specific schedules`
  }
  return null
}
