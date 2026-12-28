'use client'

import { useEffect, useState } from 'react'
import { History } from 'lucide-react'
import type { AdminAuditEntry } from '@/lib/console/admin-types'
import { Section } from '../controls'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'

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

function formatDate(value: string | null) {
  return value ? new Date(value).toLocaleString() : 'Not available'
}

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

  return (
    <section aria-label="Audit" className="space-y-3">
      <Section
        title="Recent activity"
        action={
          state.status === 'loaded' && (
            <Badge variant="secondary" className="font-mono text-[11px] tabular-nums">
              {state.entries.length}
            </Badge>
          )
        }
      >
        {null}
      </Section>

      {state.status === 'loading' && (
        <div role="status" className="flex flex-col gap-2">
          <Skeleton className="h-20 w-full rounded-xl" />
          <Skeleton className="h-20 w-full rounded-xl" />
        </div>
      )}
      {state.status === 'unauthorized' && (
        <Alert variant="destructive">
          <AlertDescription>Your session has expired or you are not authorized to view audit records.</AlertDescription>
        </Alert>
      )}
      {state.status === 'error' && (
        <Alert variant="destructive">
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}
      {state.status === 'loaded' && state.entries.length === 0 && (
        <Empty>
          <EmptyDescription>No audit records yet.</EmptyDescription>
        </Empty>
      )}
      {state.status === 'loaded' && state.entries.length > 0 && (
        <ol className="space-y-2.5">
          {state.entries.map((entry) => (
            <li key={entry.id}>
              <Card className="border-border/80 bg-card/70">
                <CardContent className="flex flex-col gap-1.5 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
                      <History className="h-3.5 w-3.5 text-muted-foreground" />
                      {entry.action}
                    </span>
                    <time
                      dateTime={entry.createdAt ?? undefined}
                      className="text-xs text-muted-foreground tabular-nums"
                    >
                      {formatDate(entry.createdAt)}
                    </time>
                  </div>
                  <p className="break-all text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">{entry.actor}</span> · {entry.targetType}:{' '}
                    <span className="font-mono text-foreground">{entry.targetId}</span>
                  </p>
                </CardContent>
              </Card>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}