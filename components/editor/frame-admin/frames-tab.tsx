'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, Copy, KeyRound, RotateCw } from 'lucide-react'
import { EditorButton } from '../controls'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ConsolePanel } from './console-panel'
import { formatDateTime } from './format'
import { StatusBadge } from './status-badge'

type FrameSummary = {
  identifier: string
  name: string
  updatedAt: string | null
  revision: number | null
}

type InstanceCard = {
  id: string
  createdAt: string | null
  lastSeenAt: string | null
  frame: FrameSummary | null
}

type EnrollmentResult = {
  instanceId: string
  enrollmentCode: string
  expiresAt: string
}

type InstanceState =
  | { status: 'loading' }
  | { status: 'unauthorized' }
  | { status: 'error'; message: string }
  | { status: 'loaded'; instances: InstanceCard[] }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasExactKeys(value: Record<string, unknown>, keys: string[]) {
  return Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key))
}

function isNullableDate(value: unknown): value is string | null {
  return value === null || (typeof value === 'string' && Number.isFinite(Date.parse(value)))
}

function isFrameSummary(value: unknown): value is FrameSummary {
  if (!isRecord(value)) return false
  const allowed = ['identifier', 'name', 'updatedAt', 'revision', 'screenWidthMm', 'screenHeightMm']
  if (!Object.keys(value).every((key) => allowed.includes(key))) return false
  if (!['identifier', 'name', 'updatedAt', 'revision'].every((key) => Object.hasOwn(value, key))) return false
  const screenWidthMm = value.screenWidthMm
  const screenHeightMm = value.screenHeightMm
  const validDim = (v: unknown) => v === undefined || v === null || (typeof v === 'number' && Number.isFinite(v))
  return (
    typeof value.identifier === 'string' &&
    typeof value.name === 'string' &&
    isNullableDate(value.updatedAt) &&
    (value.revision === null || (typeof value.revision === 'number' && Number.isFinite(value.revision))) &&
    validDim(screenWidthMm) &&
    validDim(screenHeightMm)
  )
}

function isInstanceCard(value: unknown): value is InstanceCard {
  if (!isRecord(value) || !hasExactKeys(value, ['id', 'createdAt', 'lastSeenAt', 'frame'])) return false
  return (
    typeof value.id === 'string' &&
    isNullableDate(value.createdAt) &&
    isNullableDate(value.lastSeenAt) &&
    (value.frame === null || isFrameSummary(value.frame))
  )
}

export function isInstanceList(value: unknown): value is { instances: InstanceCard[] } {
  return (
    isRecord(value) &&
    hasExactKeys(value, ['instances']) &&
    Array.isArray(value.instances) &&
    value.instances.every(isInstanceCard)
  )
}

function isEnrollmentResult(value: unknown): value is EnrollmentResult {
  return (
    isRecord(value) &&
    hasExactKeys(value, ['instanceId', 'enrollmentCode', 'expiresAt']) &&
    typeof value.instanceId === 'string' &&
    value.instanceId.length > 0 &&
    typeof value.enrollmentCode === 'string' &&
    value.enrollmentCode.length > 0 &&
    typeof value.expiresAt === 'string' &&
    Number.isFinite(Date.parse(value.expiresAt))
  )
}

export function FramesTab() {
  const [state, setState] = useState<InstanceState>({ status: 'loading' })
  const [issued, setIssued] = useState<EnrollmentResult | null>(null)
  const [expired, setExpired] = useState(false)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [actionError, setActionError] = useState<{ status: 'unauthorized' | 'error'; message: string } | null>(null)

  const loadInstances = useCallback(async (signal?: AbortSignal) => {
    setState({ status: 'loading' })
    try {
      const response = await fetch('/api/instances', {
        cache: 'no-store',
        credentials: 'same-origin',
        signal,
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
      if (!isInstanceList(body)) {
        setState({ status: 'error', message: 'Request error: the server returned an invalid frame list.' })
        return
      }
      setState({ status: 'loaded', instances: body.instances })
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      setState({ status: 'error', message: 'Request error: could not load frames.' })
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void loadInstances(controller.signal)
    return () => controller.abort()
  }, [loadInstances])

  useEffect(() => {
    if (!issued) return
    const delay = Math.max(0, Date.parse(issued.expiresAt) - Date.now())
    const timeout = window.setTimeout(() => {
      setIssued(null)
      setExpired(true)
    }, delay)
    return () => window.clearTimeout(timeout)
  }, [issued])

  async function copyEnrollCommand(command: string) {
    if (typeof navigator === 'undefined' || !navigator.clipboard) return
    await navigator.clipboard.writeText(command)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1500)
  }

  async function issueCode(instanceId?: string) {
    setBusy(true)
    setActionError(null)
    setIssued(null)
    setExpired(false)
    try {
      const url = instanceId
        ? `/api/instances/${encodeURIComponent(instanceId)}/rotate`
        : '/api/instances'
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({}),
      })
      if (response.status === 401 || response.status === 403) {
        setState({ status: 'unauthorized' })
        setActionError({ status: 'unauthorized', message: 'Your session has expired or you are not authorized.' })
        return
      }
      if (!response.ok) {
        setActionError({ status: 'error', message: `Request error (${response.status}) issuing the enrollment code.` })
        return
      }
      const body: unknown = await response.json()
      if (!isEnrollmentResult(body)) {
        setActionError({ status: 'error', message: 'Request error: the server returned an invalid enrollment result.' })
        return
      }
      if (Date.parse(body.expiresAt) <= Date.now()) {
        setExpired(true)
      } else {
        setIssued(body)
      }
      await loadInstances()
    } catch {
      setActionError({ status: 'error', message: 'Request error: could not issue the enrollment code.' })
    } finally {
      setBusy(false)
    }
  }

  const enrollCommand = issued
    ? `sudo kiosk-ctl enroll ${typeof window === 'undefined' ? '' : window.location.origin} ${issued.enrollmentCode}`
    : ''

  const instanceCount = state.status === 'loaded' ? state.instances.length : null

  return (
    <ConsolePanel
      title="Registered frames"
      subtitle="Frames enrolled with the console and the revision each one holds"
      meta={
        <span className="text-[11px] tabular-nums text-muted-foreground">
          {instanceCount === null ? '—' : `${instanceCount} ${instanceCount === 1 ? 'frame' : 'frames'}`}
        </span>
      }
      actions={
        state.status !== 'unauthorized' && (
          <EditorButton
            type="button"
            size="sm"
            onClick={() => void issueCode()}
            disabled={busy}
            variant="primary"
            className="h-8 text-xs"
          >
            <KeyRound className="mr-1.5 size-3.5" aria-hidden />
            {busy ? 'Working…' : 'Issue enrollment code'}
          </EditorButton>
        )
      }
    >
      {actionError && (
        <div className="border-b border-border px-4 py-3">
          <Alert variant="destructive" className="border-destructive/40 bg-destructive/10">
            <AlertDescription className="text-xs">{actionError.message}</AlertDescription>
          </Alert>
        </div>
      )}

      {issued && (
        <div className="flex flex-col gap-2.5 border-b border-border bg-muted/30 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <KeyRound className="size-3.5 shrink-0 text-success" aria-hidden />
              <h4 className="text-sm font-semibold text-foreground">One-time enrollment code</h4>
              <StatusBadge tone="success" dot>
                Active
              </StatusBadge>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 gap-1 text-xs"
              onClick={() => void copyEnrollCommand(enrollCommand)}
            >
              {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
              {copied ? 'Copied' : 'Copy command'}
            </Button>
          </div>
          <p className="break-all rounded-md border border-border bg-background/60 px-3 py-2 font-mono text-sm text-foreground">
            {issued.enrollmentCode}
          </p>
          <p className="text-[11px] leading-snug text-muted-foreground">
            Expires {formatDateTime(issued.expiresAt)}. Single-use credential for instance{' '}
            <span className="font-mono text-foreground">{issued.instanceId}</span>.
          </p>
          <pre className="overflow-x-auto rounded-md border border-border bg-background/60 p-2.5 font-mono text-[11px] whitespace-pre-wrap text-foreground">
            {enrollCommand}
          </pre>
        </div>
      )}

      {expired && (
        <div className="border-b border-border px-4 py-3">
          <Alert className="border-warning/40 bg-warning/10">
            <AlertTitle>Enrollment code expired</AlertTitle>
            <AlertDescription>Issue a new code to continue.</AlertDescription>
          </Alert>
        </div>
      )}

      {state.status === 'loading' && (
        <div role="status" aria-label="Loading registered frames" className="flex flex-col gap-2.5 p-4">
          <Skeleton className="h-20 w-full rounded-lg bg-muted" />
          <Skeleton className="h-20 w-full rounded-lg bg-muted" />
        </div>
      )}
      {state.status === 'unauthorized' && (
        <div className="px-4 py-3">
          <Alert variant="destructive" className="border-destructive/40 bg-destructive/10">
            <AlertDescription className="text-xs">
              Your session has expired or you are not authorized to manage frames.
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
      {state.status === 'loaded' && state.instances.length === 0 && (
        <p className="px-4 py-6 text-xs text-muted-foreground">No frames have been registered yet.</p>
      )}
      {state.status === 'loaded' && state.instances.length > 0 && (
        <ul className="divide-y divide-border">
          {state.instances.map((instance) => (
            <li key={instance.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="break-all text-[13px] font-semibold leading-tight text-foreground">
                    {instance.frame?.name || 'Unnamed frame'}
                  </h4>
                  <StatusBadge tone="neutral">rev {instance.frame?.revision ?? '—'}</StatusBadge>
                </div>
                <p className="mt-0.5 break-all font-mono text-[11px] leading-tight text-muted-foreground">{instance.id}</p>
                <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5">
                  <div>
                    <dt className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Created</dt>
                    <dd className="font-mono text-[11px] tabular-nums text-foreground">
                      {formatDateTime(instance.createdAt)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Updated</dt>
                    <dd className="font-mono text-[11px] tabular-nums text-foreground">
                      {formatDateTime(instance.frame?.updatedAt ?? null)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Last seen</dt>
                    <dd className="font-mono text-[11px] tabular-nums text-foreground">
                      {formatDateTime(instance.lastSeenAt)}
                    </dd>
                  </div>
                </dl>
              </div>
              <EditorButton
                type="button"
                size="sm"
                onClick={() => void issueCode(instance.id)}
                disabled={busy}
                variant="secondary"
                className="h-7 shrink-0 text-xs"
              >
                <RotateCw className="mr-1.5 size-3.5" aria-hidden />
                {busy ? 'Working…' : 'Rotate code'}
              </EditorButton>
            </li>
          ))}
        </ul>
      )}
    </ConsolePanel>
  )
}
