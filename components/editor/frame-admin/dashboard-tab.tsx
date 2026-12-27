'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Section } from '../controls'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import type {
  InstanceAction,
  InstanceCommandRecord,
  InstanceCommandStatus,
  InstanceConnectionState,
  InstanceDashboardData,
} from '@/lib/console/telemetry-types'

// ─── helpers ────────────────────────────────────────────────────────────────

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function formatUptime(seconds: number | null | undefined): string {
  if (seconds == null) return '—'
  const d = Math.floor(seconds / 86400)
  const h = Math.floor((seconds % 86400) / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  if (d > 0) return `${d}d ${h}h ${m}m`
  if (h > 0) return `${h}h ${m}m`
  return `${m}m`
}

function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null) return '—'
  if (bytes >= 1_073_741_824) return `${(bytes / 1_073_741_824).toFixed(1)} GB`
  return `${(bytes / 1_048_576).toFixed(0)} MB`
}

function formatRelative(iso: string | null | undefined): string {
  if (!iso) return 'never'
  const ms = Date.now() - Date.parse(iso)
  if (ms < 60_000) return `${Math.round(ms / 1000)}s ago`
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)}m ago`
  if (ms < 86_400_000) return `${Math.round(ms / 3_600_000)}h ago`
  return new Date(iso).toLocaleDateString()
}

function connectionPill(state: InstanceConnectionState) {
  const map: Record<InstanceConnectionState, { label: string; cls: string }> = {
    online:     { label: 'Online',     cls: 'bg-green-500 text-white' },
    stale:      { label: 'Stale',      cls: 'bg-amber-400 text-white' },
    offline:    { label: 'Offline',    cls: 'bg-red-500 text-white' },
    never_seen: { label: 'Never seen', cls: 'bg-muted text-muted-foreground' },
  }
  const { label, cls } = map[state] ?? map.never_seen
  return <Badge className={cls}>{label}</Badge>
}

export function dashboardPollDelayMs(hasActiveCommands: boolean): number {
  return hasActiveCommands ? 5_000 : 15_000
}

function commandStatusBadge(status: InstanceCommandStatus) {
  switch (status) {
    case 'pending':
      return <Badge variant="outline" className="border-yellow-400 text-yellow-600">Pending</Badge>
    case 'running':
      return (
        <Badge variant="outline" className="border-blue-400 text-blue-600 gap-1">
          <Spinner className="size-3" />
          Running
        </Badge>
      )
    case 'completed':
      return <Badge variant="outline" className="border-green-500 text-green-600">Done</Badge>
    case 'failed':
      return <Badge variant="destructive">Failed</Badge>
    case 'cancelled':
      return <Badge variant="outline" className="text-muted-foreground">Cancelled</Badge>
    default:
      return <Badge variant="outline">{status}</Badge>
  }
}

const ACTION_LABELS: Record<InstanceAction, string> = {
  sync_now:           'Sync Now',
  app_diagnostics:    'Diagnostics',
  app_restart:        'Restart App',
  app_update_check:   'Check for Update',
  app_update_apply:   'Apply Update',
  app_update_rollback: 'Rollback Update',
  device_reboot:      'Reboot Device',
  display_reload:     'Reload Display',
  db_checkpoint:      'DB Checkpoint',
  clear_sync_errors:  'Clear Sync Errors',
  fetch_logs:         'Fetch Logs',
}

// ─── types ───────────────────────────────────────────────────────────────────

type DashboardState =
  | { status: 'loading' }
  | { status: 'unauthorized' }
  | { status: 'error'; message: string }
  | { status: 'loaded'; data: InstanceDashboardData }

type DispatchState = Partial<Record<InstanceAction, 'sending' | 'done' | 'error'>>

type DashboardTabProps = {
  instanceId: string
  onBack: () => void
}

// ─── Gauge ───────────────────────────────────────────────────────────────────

function Gauge({ label, pct, detail }: { label: string; pct: number | null; detail?: string }) {
  if (pct == null) return null
  const colorClass =
    pct >= 90 ? 'text-red-600' : pct >= 75 ? 'text-amber-500' : 'text-foreground'
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-xs">
        <span className="font-medium text-muted-foreground">{label}</span>
        <span className={`font-mono font-semibold ${colorClass}`}>{pct}%</span>
      </div>
      <Progress value={pct} className="h-1.5" />
      {detail && <p className="mt-0.5 text-xs text-muted-foreground">{detail}</p>}
    </div>
  )
}

// ─── Stat card ───────────────────────────────────────────────────────────────

function StatCard({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-border bg-card p-3">
      <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <div className="text-sm text-foreground">{children}</div>
    </div>
  )
}

// ─── Action button with optional confirm dialog ───────────────────────────────

type ActionBtnProps = {
  action: InstanceAction
  payload?: Record<string, unknown>
  label?: string
  variant?: React.ComponentProps<typeof Button>['variant']
  confirmTitle?: string
  confirmDescription?: string
  disabled?: boolean
  dispatchState: DispatchState
  onDispatch: (action: InstanceAction, payload?: Record<string, unknown>) => void
}

function ActionBtn({
  action,
  payload,
  label,
  variant = 'outline',
  confirmTitle,
  confirmDescription,
  disabled,
  dispatchState,
  onDispatch,
}: ActionBtnProps) {
  const sending = dispatchState[action] === 'sending'
  const [confirmOpen, setConfirmOpen] = useState(false)
  const displayLabel = label ?? ACTION_LABELS[action]

  const btn = (
    <Button
      variant={variant}
      size="sm"
      className="h-8 text-xs"
      disabled={disabled || sending}
      onClick={confirmTitle ? undefined : () => onDispatch(action, payload)}
    >
      {sending ? <Spinner className="size-3 mr-1" /> : null}
      {displayLabel}
    </Button>
  )

  if (!confirmTitle) return btn

  return (
    <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
      <AlertDialogTrigger
        render={
          <Button
            variant={variant}
            size="sm"
            className="h-8 text-xs"
            disabled={disabled || sending}
          >
            {sending ? <Spinner className="size-3 mr-1" /> : null}
            {displayLabel}
          </Button>
        }
      />
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogTitle>{confirmTitle}</AlertDialogTitle>
          {confirmDescription && (
            <AlertDialogDescription>{confirmDescription}</AlertDialogDescription>
          )}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant={variant === 'destructive' ? 'destructive' : 'default'}
            disabled={sending}
            onClick={() => {
              setConfirmOpen(false)
              onDispatch(action, payload)
            }}
          >
            Confirm
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

// ─── Command history row ──────────────────────────────────────────────────────

function CommandRow({ cmd }: { cmd: InstanceCommandRecord }) {
  const [expanded, setExpanded] = useState(false)
  const hasLogs =
    cmd.action === 'fetch_logs' &&
    cmd.status === 'completed' &&
    cmd.result?.stdout

  return (
    <div className="flex flex-col gap-1 rounded border border-border px-3 py-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-foreground">{ACTION_LABELS[cmd.action] ?? cmd.action}</span>
        <div className="flex shrink-0 items-center gap-2">
          {commandStatusBadge(cmd.status)}
          <span className="text-muted-foreground">{formatRelative(cmd.createdAt)}</span>
        </div>
      </div>
      {cmd.result?.summary && (
        <p className="text-muted-foreground">{cmd.result.summary}</p>
      )}
      {cmd.error && (
        <p className="text-red-600">{cmd.error}</p>
      )}
      {hasLogs && (
        <button
          className="mt-1 text-left text-blue-500 hover:underline"
          onClick={() => setExpanded((x) => !x)}
        >
          {expanded ? 'Hide logs' : 'Show logs'}
        </button>
      )}
      {expanded && cmd.result?.stdout && (
        <pre className="mt-1 max-h-48 overflow-auto rounded bg-muted p-2 font-mono text-xs whitespace-pre-wrap">
          {cmd.result.stdout}
        </pre>
      )}
    </div>
  )
}

// ─── Main component ───────────────────────────────────────────────────────────

export function DashboardTab({ instanceId, onBack }: DashboardTabProps) {
  const [state, setState] = useState<DashboardState>({ status: 'loading' })
  const [dispatch, setDispatch] = useState<DispatchState>({})
  const [cmdError, setCmdError] = useState<string | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pollNowRef = useRef<() => void>(() => {})

  const hasActiveCmds = useCallback((data: InstanceDashboardData) =>
    data.recentCommands.some((c) => c.status === 'pending' || c.status === 'running'),
  [])

  const load = useCallback(async (signal: AbortSignal) => {
    try {
      const res = await fetch(`/api/instances/${instanceId}/status`, { signal })
      if (res.status === 401 || res.status === 403) {
        setState({ status: 'unauthorized' })
        return
      }
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        setState({
          status: 'error',
          message: (isRecord(body) && typeof body.error === 'string' ? body.error : null) ?? `HTTP ${res.status}`,
        })
        return
      }
      const data = await res.json() as InstanceDashboardData
      setState({ status: 'loaded', data })
      return data
    } catch (err) {
      if ((err as Error).name === 'AbortError') return
      setState({ status: 'error', message: (err as Error).message ?? 'Network error' })
    }
  }, [instanceId])

  useEffect(() => {
    const controller = new AbortController()
    let cancelled = false

    const clearTimer = () => {
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = null
    }

    const schedule = (delayMs: number) => {
      if (cancelled || controller.signal.aborted) return
      clearTimer()
      timerRef.current = setTimeout(() => void tick(), delayMs)
    }

    async function tick() {
      if (cancelled) return
      const data = await load(controller.signal)
      if (cancelled || controller.signal.aborted) return
      schedule(dashboardPollDelayMs(Boolean(data && hasActiveCmds(data))))
    }

    pollNowRef.current = () => {
      clearTimer()
      void tick()
    }
    void tick()

    return () => {
      cancelled = true
      controller.abort()
      clearTimer()
      pollNowRef.current = () => {}
    }
  }, [load, hasActiveCmds])

  const dispatchAction = useCallback(async (action: InstanceAction, payload?: Record<string, unknown>) => {
    setCmdError(null)
    setDispatch((d) => ({ ...d, [action]: 'sending' }))
    try {
      const res = await fetch(`/api/instances/${instanceId}/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, payload }),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        const msg = (isRecord(body) && typeof body.error === 'string' ? body.error : null) ?? `HTTP ${res.status}`
        setCmdError(msg)
        setDispatch((d) => ({ ...d, [action]: 'error' }))
        return
      }
      setDispatch((d) => ({ ...d, [action]: 'done' }))
      // Reload immediately and recompute the poll delay from the new data.
      pollNowRef.current()
    } catch (err) {
      setCmdError((err as Error).message ?? 'Network error')
      setDispatch((d) => ({ ...d, [action]: 'error' }))
    }
  }, [instanceId])

  const backControl = (
    <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={onBack}>
      ← Back
    </Button>
  )

  // ── Loading ──
  if (state.status === 'loading') {
    return (
      <div className="flex flex-col gap-3">
        <div>{backControl}</div>
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    )
  }

  if (state.status === 'unauthorized') {
    return (
      <div className="flex flex-col gap-3">
        <div>{backControl}</div>
        <Alert variant="destructive">
          <AlertDescription>You do not have permission to view this frame.</AlertDescription>
        </Alert>
      </div>
    )
  }

  if (state.status === 'error') {
    return (
      <div className="flex flex-col gap-3">
        <div>{backControl}</div>
        <Alert variant="destructive">
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      </div>
    )
  }

  const { data } = state
  const { instance, frame, telemetry, canvas, recentCommands } = data
  const t = telemetry

  const memPct =
    t?.memoryUsedBytes != null && t.memoryTotalBytes
      ? Math.round((t.memoryUsedBytes / t.memoryTotalBytes) * 100)
      : null

  const diskPct =
    t?.storageUsedBytes != null && t?.storageTotalBytes
      ? Math.round((t.storageUsedBytes / t.storageTotalBytes) * 100)
      : null

  return (
    <div className="flex flex-col gap-4">
      {/* ── Header ── */}
      <div className="flex items-start gap-2">
        {backControl}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate font-semibold text-foreground">
              {frame?.name ?? instance.id}
            </p>
            {connectionPill(instance.connectionState)}
          </div>
          <p className="font-mono text-xs text-muted-foreground">{instance.id}</p>
          <p className="text-xs text-muted-foreground">Last seen {formatRelative(instance.lastSeenAt)}</p>
        </div>
      </div>

      <Separator />

      {!t && (
        <Alert>
          <AlertDescription>No telemetry received yet. The frame will report on its next sync cycle.</AlertDescription>
        </Alert>
      )}

      {/* ── Status grid ── */}
      {t && (
        <Section title="Status">
          <div className="grid grid-cols-2 gap-2">
            <StatCard label="System uptime">
              {formatUptime(t.uptimeSeconds)}
            </StatCard>
            <StatCard label="App uptime">
              {formatUptime(t.appUptimeSeconds)}
            </StatCard>
            <StatCard label="App health">
              <div className="flex flex-wrap gap-1">
                <Badge
                  variant="outline"
                  className={
                    t.appStatus === 'healthy'
                      ? 'border-green-500 text-green-600'
                      : t.appStatus === 'degraded'
                        ? 'border-amber-400 text-amber-600'
                        : 'border-red-500 text-red-600'
                  }
                >
                  {t.appStatus}
                </Badge>
              </div>
              {t.details?.healthChecks?.filter((h) => !h.ok).map((h) => (
                <p key={h.name} className="mt-1 text-xs text-red-600">
                  ✕ {h.name}: {h.detail}
                </p>
              ))}
            </StatCard>
            <StatCard label="System health">
              <Badge
                variant="outline"
                className={
                  t.systemStatus === 'healthy'
                    ? 'border-green-500 text-green-600'
                    : t.systemStatus === 'warning'
                      ? 'border-amber-400 text-amber-600'
                      : 'border-red-500 text-red-600'
                }
              >
                {t.systemStatus}
              </Badge>
            </StatCard>
            <StatCard label="Sync">
              <p className={t.syncConflictCount ? 'text-amber-600' : undefined}>{t.syncStatus ?? '—'}</p>
              <p className="text-xs text-muted-foreground">
                Last sync {formatRelative(t.lastSyncAt)}
              </p>
              {(t.syncQueueDepth ?? 0) > 0 && (
                <p className="text-xs text-amber-600">{t.syncQueueDepth} queued ops</p>
              )}
              {(t.syncConflictCount ?? 0) > 0 && (
                <p className="text-xs text-red-600">{t.syncConflictCount} conflicts</p>
              )}
              {t.syncError && (
                <p className="text-xs text-red-600 truncate" title={t.syncError}>{t.syncError}</p>
              )}
            </StatCard>
            {canvas && (
              <StatCard label="Canvas">
                <p>Rev {canvas.revision}{canvas.reportedRevision != null ? ` / seen ${canvas.reportedRevision}` : ''}</p>
                {canvas.fpsAvg != null && (
                  <p className="text-xs text-muted-foreground">{canvas.fpsAvg.toFixed(1)} fps avg</p>
                )}
              </StatCard>
            )}
          </div>
        </Section>
      )}

      {/* ── Resources ── */}
      {t && (t.cpuUsagePct != null || memPct != null || diskPct != null) && (
        <Section title="Resources">
          <div className="flex flex-col gap-3">
            {t.cpuUsagePct != null && (
              <Gauge
                label="CPU"
                pct={t.cpuUsagePct}
                detail={[
                  t.loadAvg1m != null && `load ${t.loadAvg1m?.toFixed(2)}`,
                  t.loadAvg5m != null && `/ ${t.loadAvg5m?.toFixed(2)}`,
                  t.loadAvg15m != null && `/ ${t.loadAvg15m?.toFixed(2)}`,
                  t.cpuCores != null && `· ${t.cpuCores} cores`,
                ].filter(Boolean).join(' ')}
              />
            )}
            {memPct != null && (
              <Gauge
                label="Memory"
                pct={memPct}
                detail={`${formatBytes(t?.memoryUsedBytes)} / ${formatBytes(t?.memoryTotalBytes)} used`}
              />
            )}
            {diskPct != null && (
              <Gauge
                label="Storage"
                pct={diskPct}
                detail={`${formatBytes(t?.storageFreeBytes)} free of ${formatBytes(t?.storageTotalBytes)}`}
              />
            )}
          </div>
        </Section>
      )}

      {/* ── Version info ── */}
      {t && (
        <Section title="Versions">
          <div className="flex flex-col gap-1 text-xs text-muted-foreground">
            {t.appVersion && <p><span className="font-medium text-foreground">App</span> v{t.appVersion}</p>}
            {t.installerVersion && <p><span className="font-medium text-foreground">Installer</span> v{t.installerVersion}</p>}
            {t.nodeVersion && <p><span className="font-medium text-foreground">Node</span> {t.nodeVersion}</p>}
            {t.nextVersion && <p><span className="font-medium text-foreground">Next.js</span> {t.nextVersion}</p>}
            {t.osName && <p><span className="font-medium text-foreground">OS</span> {t.osName} {t.osArch}</p>}
            {t.hostname && <p><span className="font-medium text-foreground">Host</span> {t.hostname}</p>}
            {t.details?.dependencies && Object.entries(t.details.dependencies)
              .filter(([k]) => k !== 'next')
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([k, v]) => (
                <p key={k}><span className="font-medium text-foreground">{k}</span> {v}</p>
              ))}
          </div>
          {t.updateAvailable && (
            <Alert className="mt-2 border-blue-300 bg-blue-50 dark:bg-blue-950">
              <AlertDescription className="text-blue-700 dark:text-blue-300">
                Update available → v{t.latestVersion}
                {t.updateChannel && ` (${t.updateChannel})`}
              </AlertDescription>
            </Alert>
          )}
        </Section>
      )}

      {/* ── Actions ── */}
      <Section title="Actions">
        {cmdError && (
          <Alert variant="destructive" className="mb-2">
            <AlertDescription>{cmdError}</AlertDescription>
          </Alert>
        )}
        <div className="grid grid-cols-2 gap-2">
          <ActionBtn action="sync_now" dispatchState={dispatch} onDispatch={dispatchAction} />
          <ActionBtn action="app_diagnostics" label="Diagnostics" payload={{ fix: false }} dispatchState={dispatch} onDispatch={dispatchAction} />
          <ActionBtn action="app_diagnostics" label="Fix & Diagnose" payload={{ fix: true }} dispatchState={dispatch} onDispatch={dispatchAction} />
          <ActionBtn action="display_reload" dispatchState={dispatch} onDispatch={dispatchAction} />
          <ActionBtn
            action="app_restart"
            dispatchState={dispatch}
            onDispatch={dispatchAction}
            confirmTitle="Restart the app?"
            confirmDescription="The frame will be temporarily unavailable while the app restarts."
          />
          <ActionBtn action="fetch_logs" label="Fetch Logs" payload={{ lines: 100 }} dispatchState={dispatch} onDispatch={dispatchAction} />
          <ActionBtn action="app_update_check" dispatchState={dispatch} onDispatch={dispatchAction} />
          <ActionBtn
            action="app_update_apply"
            dispatchState={dispatch}
            onDispatch={dispatchAction}
            disabled={!t?.updateAvailable}
            confirmTitle="Apply update?"
            confirmDescription="The frame will be temporarily unavailable while the update installs."
          />
          <ActionBtn
            action="app_update_rollback"
            dispatchState={dispatch}
            onDispatch={dispatchAction}
            confirmTitle="Rollback update?"
            confirmDescription="This will revert the app to the previous installed version."
          />
          <ActionBtn action="db_checkpoint" dispatchState={dispatch} onDispatch={dispatchAction} />
          <ActionBtn action="clear_sync_errors" dispatchState={dispatch} onDispatch={dispatchAction} />
          <ActionBtn
            action="device_reboot"
            variant="destructive"
            dispatchState={dispatch}
            onDispatch={dispatchAction}
            confirmTitle="Reboot the device?"
            confirmDescription="The frame will go offline and restart. This may take a minute."
          />
        </div>
      </Section>

      {/* ── Command history ── */}
      <Section title="Recent commands">
        {recentCommands.length === 0 ? (
          <p className="text-xs text-muted-foreground">No commands dispatched yet.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {recentCommands.map((cmd) => (
              <CommandRow key={cmd.id} cmd={cmd} />
            ))}
          </div>
        )}
      </Section>
    </div>
  )
}
