'use client'

import { useCallback, useEffect, useState } from 'react'
import { GitMerge, Trash2 } from 'lucide-react'
import type { AdminConflict } from '@/lib/console/admin-types'
import { EditorButton, Section } from '../controls'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'

type ConflictState =
  | { status: 'loading' }
  | { status: 'unauthorized' }
  | { status: 'error'; message: string }
  | { status: 'loaded'; conflicts: AdminConflict[] }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasExactKeys(value: Record<string, unknown>, keys: string[]) {
  return Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key))
}

function isConflict(value: unknown): value is AdminConflict {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      'id',
      'instanceId',
      'entityType',
      'entityId',
      'localRevision',
      'remoteRevision',
      'status',
      'createdAt',
    ])
  )
    return false

  return (
    typeof value.id === 'string' &&
    typeof value.instanceId === 'string' &&
    typeof value.entityType === 'string' &&
    typeof value.entityId === 'string' &&
    typeof value.localRevision === 'number' &&
    Number.isFinite(value.localRevision) &&
    typeof value.remoteRevision === 'number' &&
    Number.isFinite(value.remoteRevision) &&
    (value.status === 'open' || value.status === 'rejected') &&
    (value.createdAt === null || (typeof value.createdAt === 'string' && Number.isFinite(Date.parse(value.createdAt))))
  )
}

function isConflictList(value: unknown): value is { conflicts: AdminConflict[] } {
  return (
    isRecord(value) &&
    hasExactKeys(value, ['conflicts']) &&
    Array.isArray(value.conflicts) &&
    value.conflicts.every(isConflict)
  )
}

function formatDate(value: string | null) {
  return value ? new Date(value).toLocaleString() : 'Not available'
}

export function ConflictsTab() {
  const [state, setState] = useState<ConflictState>({ status: 'loading' })
  const [busyId, setBusyId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<{ id: string; message: string } | null>(null)

  const loadConflicts = useCallback(async () => {
    setState({ status: 'loading' })
    try {
      const response = await fetch('/api/sync/conflicts', {
        cache: 'no-store',
        credentials: 'same-origin',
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
      if (!isConflictList(body)) {
        setState({ status: 'error', message: 'Request error: the server returned an invalid conflict list.' })
        return
      }
      setState({ status: 'loaded', conflicts: body.conflicts })
    } catch {
      setState({ status: 'error', message: 'Request error: could not load conflicts.' })
    }
  }, [])

  useEffect(() => {
    void loadConflicts()
  }, [loadConflicts])

  async function resolveConflict(conflict: AdminConflict, resolution: 'local' | 'remote' | 'discard') {
    setBusyId(conflict.id)
    setActionError(null)
    try {
      const formData = new FormData()
      formData.set('resolution', resolution)
      const response = await fetch(`/api/sync/conflicts/${encodeURIComponent(conflict.id)}/resolve`, {
        method: 'POST',
        credentials: 'same-origin',
        body: formData,
      })
      if (response.status === 401 || response.status === 403) {
        setState({ status: 'unauthorized' })
        return
      }
      if (!response.ok) {
        setActionError({ id: conflict.id, message: `Request error (${response.status}) resolving this conflict.` })
        return
      }
      const body: unknown = await response.json()
      if (!isRecord(body) || !hasExactKeys(body, ['ok']) || body.ok !== true) {
        setActionError({ id: conflict.id, message: 'Request error: the server returned an invalid result.' })
        return
      }
      await loadConflicts()
    } catch {
      setActionError({ id: conflict.id, message: 'Request error: could not resolve this conflict.' })
    } finally {
      setBusyId(null)
    }
  }

  async function discardRejected() {
    setBusyId('discard-all')
    setActionError(null)
    try {
      const response = await fetch('/api/sync/conflicts', {
        method: 'POST',
        credentials: 'same-origin',
      })
      if (response.status === 401 || response.status === 403) {
        setState({ status: 'unauthorized' })
        return
      }
      if (!response.ok) {
        setActionError({ id: 'discard-all', message: `Request error (${response.status}) discarding rejected conflicts.` })
        await loadConflicts()
        return
      }
      const body: unknown = await response.json()
      if (!isRecord(body) || body.ok !== true || typeof body.discarded !== 'number') {
        setActionError({ id: 'discard-all', message: 'Request error: the server returned an invalid result.' })
        await loadConflicts()
        return
      }
      await loadConflicts()
    } catch {
      setActionError({ id: 'discard-all', message: 'Request error: could not discard rejected conflicts.' })
      await loadConflicts()
    } finally {
      setBusyId(null)
    }
  }

  return (
    <section aria-label="Conflicts" className="space-y-3">
      <Section
        title="Open and rejected conflicts"
        action={
          state.status === 'loaded' && (
            <div className="flex items-center gap-2">
              <Badge variant="secondary" className="font-mono text-[11px] tabular-nums">
                {state.conflicts.length}
              </Badge>
              {state.conflicts.some((conflict) => conflict.status === 'rejected') && (
                <EditorButton
                  type="button"
                  onClick={() => void discardRejected()}
                  disabled={busyId !== null}
                  variant="destructive"
                  className="text-xs"
                >
                  <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                  {busyId === 'discard-all' ? 'Working…' : 'Discard all rejected'}
                </EditorButton>
              )}
            </div>
          )
        }
      >
        {null}
      </Section>

      {state.status === 'loading' && (
        <div role="status" className="flex flex-col gap-2.5">
          <Skeleton className="h-28 w-full rounded-xl" />
          <Skeleton className="h-28 w-full rounded-xl" />
        </div>
      )}
      {state.status === 'unauthorized' && (
        <Alert variant="destructive">
          <AlertDescription>Your session has expired or you are not authorized to view conflicts.</AlertDescription>
        </Alert>
      )}
      {state.status === 'error' && (
        <Alert variant="destructive">
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}
      {actionError?.id === 'discard-all' && (
        <Alert variant="destructive">
          <AlertDescription>{actionError.message}</AlertDescription>
        </Alert>
      )}
      {state.status === 'loaded' && state.conflicts.length === 0 && (
        <Empty>
          <EmptyDescription>No open or rejected conflicts.</EmptyDescription>
        </Empty>
      )}
      {state.status === 'loaded' && state.conflicts.length > 0 && (
        <ul className="space-y-3">
          {state.conflicts.map((conflict) => (
            <li key={conflict.id}>
              <Card className="border-border/80 bg-card/70">
                <CardContent className="space-y-3 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="mb-1 flex items-center gap-2">
                        <Badge
                          variant={conflict.status === 'open' ? 'outline' : 'destructive'}
                          className={
                            conflict.status === 'open'
                              ? 'border-amber-500/40 bg-amber-500/10 text-amber-400 uppercase'
                              : 'uppercase'
                          }
                        >
                          {conflict.status}
                        </Badge>
                        <span className="text-sm font-semibold text-foreground">{conflict.entityType}</span>
                      </div>
                      <p className="break-all font-mono text-xs text-muted-foreground">{conflict.entityId}</p>
                    </div>
                  </div>

                  <dl className="grid grid-cols-1 gap-2 rounded-md border border-border/60 bg-muted/20 p-2.5 text-xs sm:grid-cols-3">
                    <div>
                      <dt className="text-muted-foreground">Frame</dt>
                      <dd className="break-all font-mono">{conflict.instanceId}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Revisions</dt>
                      <dd className="font-mono tabular-nums">
                        {conflict.localRevision} local / {conflict.remoteRevision} remote
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Created</dt>
                      <dd className="tabular-nums">{formatDate(conflict.createdAt)}</dd>
                    </div>
                  </dl>

                  <div className="flex flex-wrap items-center gap-2">
                    {conflict.status === 'open' ? (
                      <>
                        <EditorButton
                          type="button"
                          onClick={() => void resolveConflict(conflict, 'remote')}
                          disabled={busyId !== null}
                          variant="secondary"
                          className="text-xs"
                        >
                          <GitMerge className="mr-1.5 h-3.5 w-3.5" />
                          {busyId === conflict.id ? 'Working…' : 'Use remote'}
                        </EditorButton>
                        <EditorButton
                          type="button"
                          onClick={() => void resolveConflict(conflict, 'local')}
                          disabled={busyId !== null}
                          variant="secondary"
                          className="text-xs"
                        >
                          {busyId === conflict.id ? 'Working…' : 'Use local'}
                        </EditorButton>
                      </>
                    ) : (
                      <EditorButton
                        type="button"
                        onClick={() => void resolveConflict(conflict, 'discard')}
                        disabled={busyId !== null}
                        variant="destructive"
                        className="text-xs"
                      >
                        <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                        {busyId === conflict.id ? 'Working…' : 'Discard'}
                      </EditorButton>
                    )}
                    {actionError?.id === conflict.id && (
                      <Alert variant="destructive" className="w-full text-xs">
                        <AlertDescription>{actionError.message}</AlertDescription>
                      </Alert>
                    )}
                  </div>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}