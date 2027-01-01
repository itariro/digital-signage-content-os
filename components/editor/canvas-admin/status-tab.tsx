'use client'

import useSWR from 'swr'
import {
  STATUS_POLL_MS,
  canvasProblems,
  isSlotReporting,
  type CanvasStatusRow,
} from '@/lib/canvas/problems'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { ConsolePanel } from '../frame-admin/console-panel'
import { StatusBadge } from '../frame-admin/status-badge'

type StatusResponse = {
  rows: CanvasStatusRow[]
  serverNow: number
  pollMs: number
}

type CanvasGroup = {
  canvasId: string
  canvasName: string
  rows: CanvasStatusRow[]
}

async function fetchStatus(url: string): Promise<StatusResponse> {
  const response = await fetch(url, { cache: 'no-store', credentials: 'same-origin' })
  if (response.status === 401) throw new Error('Sign in as an operator to view canvas status.')
  if (!response.ok) throw new Error(`Status request failed (${response.status}).`)
  return response.json() as Promise<StatusResponse>
}

function formatSeen(reportedAtMs: number | null, nowMs: number): string {
  if (reportedAtMs === null) return 'No report yet'
  const seconds = Math.max(0, Math.round((nowMs - reportedAtMs) / 1000))
  if (seconds < 60) return `${seconds}s ago`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  return `${Math.floor(minutes / 60)}h ago`
}

function formatClock(row: CanvasStatusRow): string {
  if (row.clockOffsetMs === null || row.clockUncertaintyMs === null) return 'No sample'
  return `${Math.round(row.clockOffsetMs)} ms / ${Math.round(row.clockUncertaintyMs)} ms / ${row.clockQuality ?? 'unknown'}`
}

function formatNumber(value: number | null): string {
  return value === null ? 'None' : String(value)
}

function formatFps(value: number | null): string {
  return value === null ? 'None' : value.toFixed(1)
}

function groupRows(rows: CanvasStatusRow[]): CanvasGroup[] {
  const groups: CanvasGroup[] = []
  const byCanvas = new Map<string, CanvasGroup>()
  for (const row of rows) {
    let group = byCanvas.get(row.canvasId)
    if (!group) {
      group = { canvasId: row.canvasId, canvasName: row.canvasName, rows: [] }
      byCanvas.set(row.canvasId, group)
      groups.push(group)
    }
    group.rows.push(row)
  }
  return groups
}

const HEAD_CLASS = 'h-8 px-3 text-[10px] font-medium uppercase tracking-wider text-muted-foreground'
const SUMMARY_CLASS = 'rounded-lg border border-border bg-card px-3 py-2.5'

export function StatusTab({ layoutId }: { layoutId?: string }) {
  const query = layoutId ? `?layoutId=${encodeURIComponent(layoutId)}` : ''
  const { data, error, isLoading } = useSWR<StatusResponse>(
    `/api/canvas/status${query}`,
    fetchStatus,
    { refreshInterval: STATUS_POLL_MS, revalidateOnFocus: true },
  )

  if (error instanceof Error) {
    return (
      <Alert variant="destructive" className="border-destructive/40 bg-destructive/10">
        <AlertDescription className="text-xs">{error.message}</AlertDescription>
      </Alert>
    )
  }
  if (isLoading || !data) {
    return (
      <div role="status" aria-label="Loading canvas status" className="flex flex-col gap-3">
        <Skeleton className="h-24 w-full rounded-lg bg-muted" />
        <Skeleton className="h-40 w-full rounded-lg bg-muted" />
      </div>
    )
  }

  const now = data.serverNow
  const groups = groupRows(data.rows)

  if (groups.length === 0) {
    return (
      <ConsolePanel title="Wall status" subtitle="Live reports from deployed canvases">
        <p className="px-4 py-6 text-xs text-muted-foreground">No deployed canvases are reporting yet.</p>
      </ConsolePanel>
    )
  }

  const reportingCount = data.rows.filter((row) => isSlotReporting(row, now, STATUS_POLL_MS)).length
  const problemCount = data.rows.filter((row) => canvasProblems(row, now, STATUS_POLL_MS).length > 0).length
  const pollSeconds = Math.max(1, Math.round(STATUS_POLL_MS / 1000))

  return (
    <div className="flex flex-col gap-4" aria-live="polite">
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-2.5">
        <div className={SUMMARY_CLASS}>
          <dt className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Canvases</dt>
          <dd className="mt-1 font-mono text-lg font-semibold leading-none tabular-nums text-foreground">{groups.length}</dd>
        </div>
        <div className={SUMMARY_CLASS}>
          <dt className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Slots reporting</dt>
          <dd className="mt-1 font-mono text-lg font-semibold leading-none tabular-nums text-foreground">{reportingCount}</dd>
        </div>
        <div className={SUMMARY_CLASS}>
          <dt className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">With problems</dt>
          <dd className={`mt-1 font-mono text-lg font-semibold leading-none tabular-nums ${problemCount === 0 ? 'text-foreground' : 'text-destructive'}`}>
            {problemCount}
          </dd>
        </div>
      </dl>

      {groups.map((group) => {
        const groupProblems = group.rows.filter((row) => canvasProblems(row, now, STATUS_POLL_MS).length > 0).length
        const slotLabel = `${group.rows.length} slot${group.rows.length === 1 ? '' : 's'}`
        return (
          <ConsolePanel
            key={group.canvasId}
            title={group.canvasName}
            subtitle={`${slotLabel} · polled every ${pollSeconds}s`}
            meta={
              <StatusBadge tone={groupProblems === 0 ? 'success' : 'danger'} dot>
                {groupProblems === 0 ? 'All healthy' : `${groupProblems} with problems`}
              </StatusBadge>
            }
          >
            <div className="overflow-x-auto">
              <Table className="text-xs">
                <TableHeader>
                  <TableRow className="border-border hover:bg-transparent">
                    <TableHead className={`${HEAD_CLASS} pl-4`}>Marker</TableHead>
                    <TableHead className={HEAD_CLASS}>Frame</TableHead>
                    <TableHead className={HEAD_CLASS}>Last seen</TableHead>
                    <TableHead className={HEAD_CLASS}>Sync</TableHead>
                    <TableHead className={HEAD_CLASS}>Delivered</TableHead>
                    <TableHead className={HEAD_CLASS}>Rendering</TableHead>
                    <TableHead className={HEAD_CLASS}>Clock</TableHead>
                    <TableHead className={HEAD_CLASS}>Viewport</TableHead>
                    <TableHead className={`${HEAD_CLASS} text-right`}>FPS</TableHead>
                    <TableHead className={`${HEAD_CLASS} pr-4`}>Problems</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {group.rows.map((row) => {
                    const problems = canvasProblems(row, now, STATUS_POLL_MS)
                    return (
                      <TableRow key={`${row.canvasId}:${row.slotId}`} className="border-border/70 align-top hover:bg-muted/30">
                        <TableCell className="py-2 pl-4 font-mono text-[11px] font-medium text-foreground">
                          {row.marker || 'Unassigned'}
                        </TableCell>
                        <TableCell className="py-2">
                          <span className="block text-[11px] font-medium text-foreground">
                            {(row.frameName ?? row.frameId) || 'Unassigned'}
                          </span>
                          {row.frameId ? (
                            <span className="block break-all font-mono text-[10px] text-muted-foreground">{row.frameId}</span>
                          ) : null}
                        </TableCell>
                        <TableCell className="py-2 font-mono text-[11px] tabular-nums text-muted-foreground">
                          {formatSeen(row.reportedAtMs, now)}
                        </TableCell>
                        <TableCell className="py-2 text-[11px] text-muted-foreground">
                          {row.syncQuality === 'Unverified' ? (
                            <StatusBadge tone="warning" dot>Unverified</StatusBadge>
                          ) : (
                            row.syncQuality ?? 'Unknown'
                          )}
                        </TableCell>
                        <TableCell className="py-2 font-mono text-[11px] tabular-nums text-foreground">
                          {formatNumber(row.revision)}
                        </TableCell>
                        <TableCell className="py-2 font-mono text-[11px] tabular-nums text-foreground">
                          {formatNumber(row.reportedRevision)}
                        </TableCell>
                        <TableCell className="py-2 font-mono text-[11px] tabular-nums text-muted-foreground">
                          {formatClock(row)}
                        </TableCell>
                        <TableCell className="py-2 font-mono text-[11px] tabular-nums text-foreground">
                          {row.viewportW === null || row.viewportH === null ? '—' : `${row.viewportW}×${row.viewportH}`}
                        </TableCell>
                        <TableCell className="py-2 text-right font-mono text-[11px] tabular-nums text-foreground">
                          {formatFps(row.fpsAvg)}
                        </TableCell>
                        <TableCell className="whitespace-normal py-2 pr-4">
                          {problems.length === 0 ? (
                            <StatusBadge tone="success" dot>OK</StatusBadge>
                          ) : (
                            <span className="text-[11px] font-medium text-destructive">{problems.join(', ')}</span>
                          )}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          </ConsolePanel>
        )
      })}
    </div>
  )
}
