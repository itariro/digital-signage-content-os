'use client'

import { useEffect, useState } from 'react'
import { History } from 'lucide-react'
import type { AdminAuditEntry } from '@/lib/console/admin-types'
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
import { ConsolePanel } from './console-panel'
import { formatDateTime, formatRelative } from './format'

type AuditState =
  | { status: 'loading' }
  | { status: 'unauthorized' }
  | { status: 'error'; message: string }
  | { status: 'loaded'; entries: AdminAuditEntry[] }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasExactKeys(value: Record<string, unknown>, keys: string[]) {
  return Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key))
}

function isAuditEntry(value: unknown): value is AdminAuditEntry {
  if (!isRecord(value) || !hasExactKeys(value, ['id', 'actor', 'action', 'targetType', 'targetId', 'createdAt']))
    return false
  return (
    typeof value.id === 'string' &&
    typeof value.actor === 'string' &&
    typeof value.action === 'string' &&
    typeof value.targetType === 'string' &&
    typeof value.targetId === 'string' &&
    (value.createdAt === null || (typeof value.createdAt === 'string' && Number.isFinite(Date.parse(value.createdAt))))
  )
}

function isAuditList(value: unknown): value is { entries: AdminAuditEntry[] } {
  return (
    isRecord(value) &&
    hasExactKeys(value, ['entries']) &&
    Array.isArray(value.entries) &&
    value.entries.length <= 20 &&
    value.entries.every(isAuditEntry)
  )
}

const HEAD_CLASS = 'h-8 text-[10px] font-medium uppercase tracking-wider text-muted-foreground'

export function AuditTab() {
  const [state, setState] = useState<AuditState>({ status: 'loading' })

  useEffect(() => {
    const controller = new AbortController()
    async function loadAudit() {
      setState({ status: 'loading' })
      try {
        const response = await fetch('/api/audit', {
          cache: 'no-store',
          credentials: 'same-origin',
          signal: controller.signal,
        })
        if (response.status === 401 || response.status === 403) {
          setState({ status: 'unauthorized' })
          return
        }
        if (!response.ok) {
          setState({ status: 'error', message: `Request error (${response.status}).` })
          return
        }
        const body: unknown = await response.json()
        if (!isAuditList(body)) {
          setState({ status: 'error', message: 'Request error: the server returned an invalid audit list.' })
          return
        }
        setState({ status: 'loaded', entries: body.entries })
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return
        setState({ status: 'error', message: 'Request error: could not load audit records.' })
      }
    }
    void loadAudit()
    return () => controller.abort()
  }, [])

  const entries = state.status === 'loaded' ? state.entries : []

  return (
    <ConsolePanel
      title="Recent activity"
      subtitle="Administrative actions recorded by the console"
      meta={
        state.status === 'loaded' ? (
          <span className="text-[11px] tabular-nums text-muted-foreground">
            {entries.length} {entries.length === 1 ? 'entry' : 'entries'}
          </span>
        ) : null
      }
    >
      {state.status === 'loading' && (
        <div role="status" aria-label="Loading audit records" className="flex flex-col gap-2.5 p-4">
          <Skeleton className="h-20 w-full rounded-lg bg-muted" />
          <Skeleton className="h-20 w-full rounded-lg bg-muted" />
        </div>
      )}
      {state.status === 'unauthorized' && (
        <div className="px-4 py-3">
          <Alert variant="destructive" className="border-destructive/40 bg-destructive/10">
            <AlertDescription className="text-xs">
              Your session has expired or you are not authorized to view audit records.
            </AlertDescription>
          </Alert>
        </div>
      )}
      {state.status === 'error' && (
        <div className="px-4 py-3">
          <Alert variant="destructive" className="border-destructive/40 bg-destructive/10">
            <AlertDescription className="text-xs">{state.message}</AlertDescription>
          </Alert>
        </div>
      )}
      {state.status === 'loaded' && entries.length === 0 && (
        <p className="px-4 py-6 text-xs text-muted-foreground">No audit records yet.</p>
      )}
      {state.status === 'loaded' && entries.length > 0 && (
        <Table className="text-xs">
          <TableHeader>
            <TableRow className="border-border hover:bg-transparent">
              <TableHead className={`${HEAD_CLASS} pl-4`}>Action</TableHead>
              <TableHead className={`${HEAD_CLASS} hidden md:table-cell`}>Actor</TableHead>
              <TableHead className={HEAD_CLASS}>Target</TableHead>
              <TableHead className={`${HEAD_CLASS} pr-4 text-right`}>Timestamp</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.map((entry) => (
              <TableRow key={entry.id} className="border-border/70 hover:bg-muted/30">
                <TableCell className="py-2 pl-4 align-top whitespace-normal">
                  <span className="flex items-center gap-1.5 text-xs font-medium leading-snug text-foreground">
                    <History className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                    {entry.action}
                  </span>
                </TableCell>
                <TableCell className="hidden max-w-[14rem] py-2 align-top whitespace-normal text-[11px] text-muted-foreground md:table-cell">
                  <span className="break-all">{entry.actor}</span>
                </TableCell>
                <TableCell className="py-2 align-top whitespace-normal text-[11px]">
                  <span className="text-muted-foreground">{entry.targetType}:</span>{' '}
                  <span className="break-all font-mono text-foreground">{entry.targetId}</span>
                  <span className="mt-0.5 block break-all text-muted-foreground md:hidden">{entry.actor}</span>
                </TableCell>
                <TableCell className="py-2 pr-4 align-top text-right text-[11px] tabular-nums text-muted-foreground">
                  <time dateTime={entry.createdAt ?? undefined} title={formatDateTime(entry.createdAt)}>
                    {entry.createdAt ? formatRelative(entry.createdAt) : 'Not available'}
                  </time>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </ConsolePanel>
  )
}
