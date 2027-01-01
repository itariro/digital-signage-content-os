export type CanvasClockQuality = 'good' | 'fair' | 'poor'

export type CanvasProblem =
  | 'Frame missing'
  | 'No report yet'
  | 'Offline'
  | 'Out of date'
  | 'Clock drift risk'
  | 'Wrong aspect ratio'
  | 'Unpublished changes'

export const CANVAS_PROBLEM_LABELS = [
  'Frame missing',
  'No report yet',
  'Offline',
  'Out of date',
  'Clock drift risk',
  'Wrong aspect ratio',
  'Unpublished changes',
] as const

export const STATUS_POLL_MS = 5000

export type CanvasSyncQuality = 'Verified' | 'Unverified'

export type CanvasStatusRow = {
  canvasId: string
  canvasName: string
  slotId: string
  marker: number
  frameId: string
  frameName: string | null
  frameExists: boolean
  isVirtual?: boolean
  syncQuality?: CanvasSyncQuality
  reportedAtMs: number | null
  revision: number
  deploymentRevision: number | null
  reportedRevision: number | null
  effectiveAtMs: number | null
  clockOffsetMs: number | null
  clockUncertaintyMs: number | null
  clockQuality: CanvasClockQuality | null
  viewportW: number | null
  viewportH: number | null
  fpsAvg: number | null
  unpublishedChanges: boolean
}

const TARGET_RATIO = 9 / 16
const RATIO_TOLERANCE = TARGET_RATIO * 0.01
const CLOCK_UNCERTAINTY_LIMIT_MS = 50
const STALE_REPORT_POLLS = 3

export function isSlotReporting(row: CanvasStatusRow, nowMs: number, pollMs: number): boolean {
  return row.reportedAtMs !== null && nowMs - row.reportedAtMs <= STALE_REPORT_POLLS * pollMs
}

export function canvasProblems(row: CanvasStatusRow, nowMs: number, pollMs: number): CanvasProblem[] {
  const problems: CanvasProblem[] = []

  if (!row.frameExists) problems.push('Frame missing')

  if (row.reportedAtMs === null) {
    problems.push('No report yet')
  } else if (!isSlotReporting(row, nowMs, pollMs)) {
    problems.push('Offline')
  }

  if (
    row.effectiveAtMs !== null &&
    nowMs >= row.effectiveAtMs &&
    row.reportedRevision !== null &&
    row.reportedRevision < row.revision
  ) {
    problems.push('Out of date')
  }

  if (
    row.clockQuality === 'poor' ||
    (row.clockUncertaintyMs !== null && row.clockUncertaintyMs > CLOCK_UNCERTAINTY_LIMIT_MS)
  ) {
    problems.push('Clock drift risk')
  }

  if (row.viewportW !== null && row.viewportH !== null && row.viewportH > 0) {
    const ratio = row.viewportW / row.viewportH
    if (Math.abs(ratio - TARGET_RATIO) > RATIO_TOLERANCE) problems.push('Wrong aspect ratio')
  }

  if (row.unpublishedChanges) problems.push('Unpublished changes')

  return problems
}
