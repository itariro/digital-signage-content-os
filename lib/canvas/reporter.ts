export type DisplayReport = {
  appliedRevision: number | null
  viewportW: number | null
  viewportH: number | null
  fpsAvg: number | null
}

// Written by a route handler, read by the instrumentation poll: share via globalThis
const shared = globalThis as typeof globalThis & { __canvasDisplayReports?: Map<string, DisplayReport> }
const reports = (shared.__canvasDisplayReports ??= new Map<string, DisplayReport>())
const MAX_REPORTS = 32

export function recordDisplayReport(instanceId: string, report: DisplayReport): void {
  if (!reports.has(instanceId) && reports.size >= MAX_REPORTS) {
    const oldest = reports.keys().next().value
    if (oldest !== undefined) reports.delete(oldest)
  }
  reports.set(instanceId, { ...report })
}

export function getDisplayReport(instanceId: string): DisplayReport | null {
  return reports.get(instanceId) ?? null
}

/** Drop the report when canvas playback ends so stale stats cannot outlive it. */
export function clearDisplayReport(instanceId: string): void {
  reports.delete(instanceId)
}

export function resetDisplayReport(): void {
  reports.clear()
}
