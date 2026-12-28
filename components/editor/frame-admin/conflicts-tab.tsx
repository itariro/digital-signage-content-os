'use client'

import { useCallback, useEffect, useState } from 'react'
import { GitMerge, Trash2 } from 'lucide-react'
import type { AdminConflict } from '@/lib/console/admin-types'
import { EditorButton } from '../controls'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Skeleton } from '@/components/ui/skeleton'
import { ConsolePanel } from './console-panel'
import { formatDateTime } from './format'
import { StatusBadge } from './status-badge'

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

  const conflicts = state.status === 'loaded' ? state.conflicts : []
  const hasRejected = conflicts.some((conflict) => conflict.status === 'rejected')
  const openCount = conflicts.filter((conflict) => conflict.status === 'open').length

  return (
    <ConsolePanel
      title="Open and rejected conflicts"
      subtitle="Rows the sync engine could not merge automatically"
      meta={
        state.status === 'loaded' ? (
          <span className="text-[11px] tabular-nums text-muted-foreground">
            {conflicts.length} total · {openCount} open
          </span>
        ) : null
      }
      actions={
        state.status === 'loaded' && hasRejected ? (
          <EditorButton
            type="button"
            size="sm"
            onClick={() => void discardRejected()}
            disabled={busyId !== null}
            variant="destructive"
            className="h-8 border border-destructive/40 text-xs"
          >
            <Trash2 className="mr-1.5 size-3.5" aria-hidden />
            {busyId === 'discard-all' ? 'Working…' : 'Discard all rejected'}
          </EditorButton>
        ) : null
      }
    >
      {actionError?.id === 'discard-all' && (
        <div className="border-b border-border px-4 py-3">
          <Alert variant="destructive" className="border-destructive/40 bg-destructive/10">
            <AlertDescription className="text-xs">{actionError.message}</AlertDescription>
          </Alert>
        </div>
      )}

      {state.status === 'loading' && (
        <div role="status" aria-label="Loading sync conflicts" className="flex flex-col gap-2.5 p-4">
          <Skeleton className="h-20 w-full rounded-lg bg-muted" />
          <Skeleton className="h-20 w-full rounded-lg bg-muted" />
        </div>
      )}
      {state.status === 'unauthorized' && (
        <div className="px-4 py-3">
          <Alert variant="destructive" className="border-destructive/40 bg-destructive/10">
            <AlertDescription className="text-xs">
              Your session has expired or you are not authorized to view conflicts.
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
      {state.status === 'loaded' && conflicts.length === 0 && (
        <p className="px-4 py-6 text-xs text-muted-foreground">No open or rejected conflicts.</p>
      )}
      {state.status === 'loaded' && conflicts.length > 0 && (
        <ul className="divide-y divide-border">
          {conflicts.map((conflict) => (
            <li key={conflict.id} className="flex flex-col gap-2.5 px-4 py-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge tone={conflict.status === 'open' ? 'warning' : 'danger'} dot>
                      {conflict.status === 'open' ? 'Open' : 'Rejected'}
                    </StatusBadge>
                    <h4 className="text-[13px] font-semibold leading-tight text-foreground">{conflict.entityType}</h4>
                  </div>
                  <p className="mt-0.5 break-all font-mono text-[11px] leading-tight text-muted-foreground">
                    {conflict.entityId}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {conflict.status === 'open' ? (
                    <>
                      <EditorButton
                        type="button"
                        size="sm"
                        onClick={() => void resolveConflict(conflict, 'remote')}
                        disabled={busyId !== null}
                        variant="secondary"
                        className="h-7 text-xs"
                      >
                        <GitMerge className="mr-1.5 size-3.5" aria-hidden />
                        {busyId === conflict.id ? 'Working…' : 'Use remote'}
                      </EditorButton>
                      <EditorButton
                        type="button"
                        size="sm"
                        onClick={() => void resolveConflict(conflict, 'local')}
                        disabled={busyId !== null}
                        variant="secondary"
                        className="h-7 text-xs"
                      >
                        {busyId === conflict.id ? 'Working…' : 'Use local'}
                      </EditorButton>
                    </>
                  ) : (
                    <EditorButton
                      type="button"
                      size="sm"
                      onClick={() => void resolveConflict(conflict, 'discard')}
                      disabled={busyId !== null}
                      variant="destructive"
                      className="h-7 border border-destructive/40 text-xs"
                    >
                      <Trash2 className="mr-1.5 size-3.5" aria-hidden />
                      {busyId === conflict.id ? 'Working…' : 'Discard'}
                    </EditorButton>
                  )}
                </div>
              </div>

              <dl className="flex flex-wrap gap-x-5 gap-y-1.5">
                <div className="min-w-0">
                  <dt className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Frame</dt>
                  <dd className="break-all font-mono text-[11px] tabular-nums text-foreground">{conflict.instanceId}</dd>
                </div>
                <div>
                  <dt className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Revisions</dt>
                  <dd className="font-mono text-[11px] tabular-nums text-foreground">
                    {conflict.localRevision} local / {conflict.remoteRevision} remote
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Created</dt>
                  <dd className="font-mono text-[11px] tabular-nums text-foreground">
                    {formatDateTime(conflict.createdAt)}
                  </dd>
                </div>
              </dl>

              {actionError?.id === conflict.id && (
                <Alert variant="destructive" className="border-destructive/40 bg-destructive/10">
                  <AlertDescription className="text-xs">{actionError.message}</AlertDescription>
                </Alert>
              )}
            </li>
          ))}
        </ul>
      )}
    </ConsolePanel>
  )
}
