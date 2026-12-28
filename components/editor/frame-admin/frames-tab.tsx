'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, Copy, KeyRound, RotateCw } from 'lucide-react'
import { EditorButton, Section } from '../controls'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'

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

function formatDate(value: string | null) {
  return value ? new Date(value).toLocaleString() : 'Not available'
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

  return (
    <section aria-label="Frames" className="space-y-4">
      <Section
        title="Registered frames"
        action={
          state.status !== 'unauthorized' && (
            <EditorButton
              type="button"
              onClick={() => void issueCode()}
              disabled={busy}
              variant="primary"
            >
              <KeyRound className="mr-1.5 h-3.5 w-3.5" />
              {busy ? 'Working…' : 'Issue enrollment code'}
            </EditorButton>
          )
        }
      >
        <div className="space-y-3">
          {actionError && (
            <Alert variant="destructive">
              <AlertDescription>{actionError.message}</AlertDescription>
            </Alert>
          )}
          {issued && (
            <Card className="border-emerald-500/30 bg-card/80">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-semibold">One-time enrollment code</CardTitle>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 gap-1 text-xs"
                  onClick={() => void copyEnrollCommand(enrollCommand)}
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Copied' : 'Copy command'}
                </Button>
              </CardHeader>
              <CardContent className="space-y-2.5">
                <p className="break-all rounded-md border border-border bg-muted/40 px-3 py-2 font-mono text-sm">
                  {issued.enrollmentCode}
                </p>
                <p className="text-xs text-muted-foreground">
                  Expires {formatDate(issued.expiresAt)}. Single-use credential for instance{' '}
                  <span className="font-mono text-foreground">{issued.instanceId}</span>.
                </p>
                <pre className="overflow-x-auto rounded-md border border-border/70 bg-muted/60 p-2.5 font-mono text-xs">
                  {enrollCommand}
                </pre>
              </CardContent>
            </Card>
          )}
          {expired && (
            <Alert>
              <AlertTitle>Enrollment code expired</AlertTitle>
              <AlertDescription>Issue a new code to continue.</AlertDescription>
            </Alert>
          )}
        </div>
      </Section>

      {state.status === 'loading' && (
        <div role="status" className="flex flex-col gap-2.5">
          <Skeleton className="h-28 w-full rounded-xl" />
          <Skeleton className="h-28 w-full rounded-xl" />
        </div>
      )}
      {state.status === 'unauthorized' && (
        <Alert variant="destructive">
          <AlertDescription>Your session has expired or you are not authorized to manage frames.</AlertDescription>
        </Alert>
      )}
      {state.status === 'error' && (
        <Alert variant="destructive">
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}
      {state.status === 'loaded' && state.instances.length === 0 && (
        <Empty>
          <EmptyDescription>No frames have been registered yet.</EmptyDescription>
        </Empty>
      )}
      {state.status === 'loaded' && state.instances.length > 0 && (
        <ul className="grid grid-cols-1 gap-3">
          {state.instances.map((instance) => (
            <li key={instance.id}>
              <Card className="border-border/80 bg-card/70">
                <CardContent className="space-y-3 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="break-all text-sm font-semibold text-foreground">
                        {instance.frame?.name || 'Unnamed frame'}
                      </h4>
                      <p className="break-all font-mono text-xs text-muted-foreground">{instance.id}</p>
                    </div>
                    <Badge variant="secondary" className="font-mono tabular-nums">
                      rev {instance.frame?.revision ?? '—'}
                    </Badge>
                  </div>
                  <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 rounded-md border border-border/60 bg-muted/20 p-2.5 text-xs sm:grid-cols-3">
                    <div>
                      <dt className="text-muted-foreground">Created</dt>
                      <dd className="tabular-nums">{formatDate(instance.createdAt)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Updated</dt>
                      <dd className="tabular-nums">{formatDate(instance.frame?.updatedAt ?? null)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Last seen</dt>
                      <dd className="tabular-nums">{formatDate(instance.lastSeenAt)}</dd>
                    </div>
                  </dl>
                  <div className="flex justify-end">
                    <EditorButton
                      type="button"
                      onClick={() => void issueCode(instance.id)}
                      disabled={busy}
                      variant="secondary"
                    >
                      <RotateCw className="mr-1.5 h-3.5 w-3.5" />
                      {busy ? 'Working…' : 'Rotate code'}
                    </EditorButton>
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