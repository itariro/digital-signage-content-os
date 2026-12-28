'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  Copy,
  Check,
  Cpu,
  HardDrive,
  MemoryStick,
  RefreshCw,
  RotateCcw,
  Terminal,
} from 'lucide-react'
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
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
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
    online: { label: 'Online', cls: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-400' },
    stale: { label: 'Stale', cls: 'border-amber-500/30 bg-amber-500/15 text-amber-400' },
    offline: { label: 'Offline', cls: 'border-red-500/30 bg-red-500/15 text-red-400' },
    never_seen: { label: 'Never seen', cls: 'border-border bg-muted text-muted-foreground' },
  }
  const { label, cls } = map[state] ?? map.never_seen
  return <Badge variant="outline" className={cls}>{label}</Badge>
}

export function dashboardPollDelayMs(hasActiveCommands: boolean): number {
  return hasActiveCommands ? 5_000 : 15_000
}

function commandStatusBadge(status: InstanceCommandStatus) {
  switch (status) {
    case 'pending':
      return <Badge variant="outline" className="border-amber-500/40 text-amber-400">Pending</Badge>
    case 'running':
      return (
        <Badge variant="outline" className="gap-1 border-sky-500/40 text-sky-400">
          <Spinner className="size-3" />
          Running
        </Badge>
      )
    case 'completed':
      return <Badge variant="outline" className="border-emerald-500/40 text-emerald-400">Done</Badge>
    case 'failed':
      return <Badge variant="destructive">Failed</Badge>
    case 'cancelled':
      return <Badge variant="outline" className="text-muted-foreground">Cancelled</Badge>
    default:
      return <Badge variant="outline">{status}</Badge>
  }
}

const ACTION_LABELS: Record<InstanceAction, string> = {
  sync_now: 'Sync Now',
  app_diagnostics: 'Diagnostics',
  app_restart: 'Restart App',
  app_update_check: 'Check for Update',
  app_update_apply: 'Apply Update',
  app_update_rollback: 'Rollback Update',
  device_reboot: 'Reboot Device',
  display_reload: 'Reload Display',
  db_checkpoint: 'DB Checkpoint',
  clear_sync_errors: 'Clear Sync Errors',
  fetch_logs: 'Fetch Logs',
}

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

function Gauge({
  label,
  icon,
  pct,
  detail,
}: {
  label: string
  icon: React.ReactNode
  pct: number | null
  detail?: string
}) {
  if (pct == null) return null
  const colorClass =
    pct >= 90 ? 'text-red-400' : pct >= 75 ? 'text-amber-400' : 'text-foreground'
  return (
    <div className="rounded-lg border border-border/70 bg-muted/20 p-3">
      <div className="mb-1.5 flex items-center justify-between text-xs tabular-nums">
        <span className="inline-flex items-center gap-1.5 font-medium text-muted-foreground">
          {icon}
          {label}
        </span>
        <span className={`font-mono font-semibold ${colorClass}`}>{pct}%</span>
      </div>
      <Progress value={pct} className="h-1.5" />
      {detail && <p className="mt-1.5 text-[11px] text-muted-foreground tabular-nums">{detail}</p>}
    </div>
  )
}

function StatCard({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Card className="border-border/80 bg-card/70">
      <CardHeader className="pb-1.5 pt-3 px-3.5">
        <CardTitle className="text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
          {label}
        </CardTitle>
      </CardHeader>
      <CardContent className="px-3.5 pb-3 text-sm text-foreground">{children}</CardContent>
    </Card>
  )
}

type ConfirmActionProps = {
  action: InstanceAction
  payload?: Record<string, unknown>
  label: string
  variant?: React.ComponentProps<typeof Button>['variant']
  confirmTitle: string
  confirmDescription: string
  disabled?: boolean
  dispatchState: DispatchState
  onDispatch: (action: InstanceAction, payload?: Record<string, unknown>) => void
}

function ConfirmActionButton({
  action,
  payload,
  label,
  variant = 'outline',
  confirmTitle,
  confirmDescription,
  disabled,
  dispatchState,
  onDispatch,
}: ConfirmActionProps) {
  const sending = dispatchState[action] === 'sending'
  const [open, setOpen] = useState(false)

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger
        render={(triggerProps) => (
          <Button
            {...triggerProps}
            variant={variant}
            size="sm"
            className="h-8 text-xs"
            disabled={disabled || sending}
          >
            {sending ? <Spinner className="mr-1.5 size-3" /> : null}
            {label}
          </Button>
        )}
      />
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{confirmTitle}</AlertDialogTitle>
          <AlertDialogDescription>{confirmDescription}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              setOpen(false)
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

function CommandRow({ cmd }: { cmd: InstanceCommandRecord }) {
  const [expanded, setExpanded] = useState(false)
  const [copied, setCopied] = useState(false)
  const hasLogs =
    cmd.action === 'fetch_logs' &&
    cmd.status === 'completed' &&
    Boolean(cmd.result?.stdout)

  async function copyLogs() {
    if (!cmd.result?.stdout || typeof navigator === 'undefined' || !navigator.clipboard) return
    await navigator.clipboard.writeText(cmd.result.stdout)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="rounded-lg border border-border/80 bg-card/60 px-3.5 py-2.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-foreground">
          {ACTION_LABELS[cmd.action] ?? cmd.action}
        </span>
        <div className="flex shrink-0 items-center gap-2">
          {commandStatusBadge(cmd.status)}
          <span className="text-muted-foreground tabular-nums">{formatRelative(cmd.createdAt)}</span>
        </div>
      </div>
      {cmd.result?.summary && (
        <p className="mt-1 text-muted-foreground">{cmd.result.summary}</p>
      )}
      {cmd.error && (
        <p className="mt-1 font-mono text-[11px] text-red-400">{cmd.error}</p>
      )}
      {hasLogs && (
        <div className="mt-2 flex items-center gap-3">
          <button
            type="button"
            className="text-sky-400 hover:underline"
            onClick={() => setExpanded((x) => !x)}
          >
            {expanded ? 'Hide logs' : 'Show logs'}
          </button>
          <button
            type="button"
            className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
            onClick={() => void copyLogs()}
          >
            {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            {copied ? 'Copied' : 'Copy logs'}
          </button>
        </div>
      )}
      {expanded && cmd.result?.stdout && (
        <pre className="mt-2 max-h-48 overflow-auto rounded-md border border-border bg-muted/50 p-2.5 font-mono text-[11px] whitespace-pre-wrap">
          {cmd.result.stdout}
        </pre>
      )}
    </div>
  )
}

export function DashboardTab({ instanceId, onBack }: DashboardTabProps) {
  const [state, setState] = useState<DashboardState>({ status: 'loading' })
  const [dispatch, setDispatch] = useState<DispatchState>({})
  const [cmdError, setCmdError] = useState<string | null>(null)
  const [versionsOpen, setVersionsOpen] = useState(false)
  const [confirmUpdate, setConfirmUpdate] = useState<'app_update_apply' | 'app_update_rollback' | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pollNowRef = useRef<() => void>(() => {})

  const hasActiveCmds = useCallback(
    (data: InstanceDashboardData) =>
      data.recentCommands.some((c) => c.status === 'pending' || c.status === 'running'),
    [],
  )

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
      const data = (await res.json()) as InstanceDashboardData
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

  const dispatchAction = useCallback(
    async (action: InstanceAction, payload?: Record<string, unknown>) => {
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
        pollNowRef.current()
      } catch (err) {
        setCmdError((err as Error).message ?? 'Network error')
        setDispatch((d) => ({ ...d, [action]: 'error' }))
      }
    },
    [instanceId],
  )

  const backControl = (
    <Button variant="ghost" size="sm" className="h-8 gap-1 px-2.5 text-xs" onClick={onBack}>
      <ArrowLeft className="h-3.5 w-3.5" />
      Back
    </Button>
  )

  if (state.status === 'loading') {
    return (
      <div className="flex flex-col gap-3">
        <div>{backControl}</div>
        <Skeleton className="h-14 w-full rounded-xl" />
        <Skeleton className="h-28 w-full rounded-xl" />
        <Skeleton className="h-36 w-full rounded-xl" />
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
  const { instance, frame, telemetry: t, canvas, recentCommands } = data

  const memPct =
    t?.memoryUsedBytes != null && t.memoryTotalBytes
      ? Math.round((t.memoryUsedBytes / t.memoryTotalBytes) * 100)
      : null

  const diskPct =
    t?.storageUsedBytes != null && t?.storageTotalBytes
      ? Math.round((t.storageUsedBytes / t.storageTotalBytes) * 100)
      : null

  const versionEntries: Array<[string, string]> = t
    ? (() => {
        const entries: Array<[string, string]> = [
          ...(t.appVersion ? ([['App', `v${t.appVersion}`]] as Array<[string, string]>) : []),
          ...(t.installerVersion ? ([['Installer', `v${t.installerVersion}`]] as Array<[string, string]>) : []),
          ...(t.nodeVersion ? ([['Node', t.nodeVersion]] as Array<[string, string]>) : []),
          ...(t.osName ? ([['OS', `${t.osName} ${t.osArch ?? ''}`.trim()]] as Array<[string, string]>) : []),
          ...(t.hostname ? ([['Host', t.hostname]] as Array<[string, string]>) : []),
        ]
        for (const [name, version] of Object.entries(t.details?.dependencies ?? {})) {
          const label = name.toLowerCase() === 'next' ? 'Next.js' : name
          if (entries.some(([existing]) => existing.toLowerCase() === label.toLowerCase())) continue
          entries.push([label, version])
        }
        if (t.nextVersion && !entries.some(([label]) => label.toLowerCase() === 'next.js')) {
          entries.push(['Next.js', t.nextVersion])
        }
        return entries
      })()
    : []

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          {backControl}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-base font-semibold tracking-tight text-foreground">
                {frame?.name ?? instance.id}
              </h2>
              {connectionPill(instance.connectionState)}
            </div>
            <p className="mt-0.5 font-mono text-xs text-muted-foreground">
              {instance.id} · Last seen {formatRelative(instance.lastSeenAt)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            className="h-8 text-xs"
            disabled={dispatch.sync_now === 'sending'}
            onClick={() => void dispatchAction('sync_now')}
          >
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Sync Now
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger
              render={(triggerProps) => (
                <Button {...triggerProps} variant="outline" size="sm" className="h-8 text-xs">
                  Diagnostics
                  <ChevronDown className="ml-1 h-3.5 w-3.5" />
                </Button>
              )}
            />
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                disabled={dispatch.app_diagnostics === 'sending'}
                onClick={() => void dispatchAction('app_diagnostics', { fix: false })}
              >
                Run Diagnostics
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={dispatch.app_diagnostics === 'sending'}
                onClick={() => void dispatchAction('app_diagnostics', { fix: true })}
              >
                Fix &amp; Diagnose
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={dispatch.display_reload === 'sending'}
                onClick={() => void dispatchAction('display_reload')}
              >
                Reload Display
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={dispatch.fetch_logs === 'sending'}
                onClick={() => void dispatchAction('fetch_logs', { lines: 100 })}
              >
                Fetch Logs
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                disabled={dispatch.db_checkpoint === 'sending'}
                onClick={() => void dispatchAction('db_checkpoint')}
              >
                DB Checkpoint
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={dispatch.clear_sync_errors === 'sending'}
                onClick={() => void dispatchAction('clear_sync_errors')}
              >
                Clear Sync Errors
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger
              render={(triggerProps) => (
                <Button {...triggerProps} variant="outline" size="sm" className="h-8 text-xs">
                  Updates
                  <ChevronDown className="ml-1 h-3.5 w-3.5" />
                </Button>
              )}
            />
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                disabled={dispatch.app_update_check === 'sending'}
                onClick={() => void dispatchAction('app_update_check')}
              >
                Check for Update
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!t?.updateAvailable || dispatch.app_update_apply === 'sending'}
                onClick={() => setConfirmUpdate('app_update_apply')}
              >
                Apply Update
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={dispatch.app_update_rollback === 'sending'}
                onClick={() => setConfirmUpdate('app_update_rollback')}
              >
                Rollback Update
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <ConfirmActionButton
            action="app_restart"
            label="Restart App"
            variant="ghost"
            confirmTitle="Restart the app?"
            confirmDescription="The frame will be temporarily unavailable while the app restarts."
            dispatchState={dispatch}
            onDispatch={dispatchAction}
          />

          <ConfirmActionButton
            action="device_reboot"
            label="Reboot Device"
            variant="destructive"
            confirmTitle="Reboot the device?"
            confirmDescription="The frame will go offline and restart. This may take a minute."
            dispatchState={dispatch}
            onDispatch={dispatchAction}
          />
        </div>
      </div>

      <Separator />

      {cmdError && (
        <Alert variant="destructive">
          <AlertDescription>{cmdError}</AlertDescription>
        </Alert>
      )}

      {t && ((t.syncConflictCount ?? 0) > 0 || t.syncStatus === 'conflicts' || Boolean(t.syncError)) && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>
            {(t.syncConflictCount ?? 0) > 0 ? `${t.syncConflictCount} sync conflicts detected` : 'Sync issue detected'}
          </AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span>{t.syncError ?? 'Conflicting records occurred during sync.'}</span>
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              disabled={dispatch.clear_sync_errors === 'sending'}
              onClick={() => void dispatchAction('clear_sync_errors')}
            >
              Clear Sync Errors
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {!t && (
        <Alert>
          <AlertDescription>No telemetry received yet. The frame will report on its next sync cycle.</AlertDescription>
        </Alert>
      )}

      {t && (
        <Section title="Status">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <StatCard label="System uptime">
              <p className="text-lg font-semibold tabular-nums">{formatUptime(t.uptimeSeconds)}</p>
              <p className="text-xs text-muted-foreground tabular-nums">
                App uptime: {formatUptime(t.appUptimeSeconds)}
              </p>
            </StatCard>
            <StatCard label="App health">
              <Badge
                variant="outline"
                className={
                  t.appStatus === 'healthy'
                    ? 'border-emerald-500/40 text-emerald-400'
                    : t.appStatus === 'degraded'
                      ? 'border-amber-500/40 text-amber-400'
                      : 'border-red-500/40 text-red-400'
                }
              >
                {t.appStatus}
              </Badge>
              {t.details?.healthChecks?.filter((h) => !h.ok).map((h) => (
                <p key={h.name} className="mt-1.5 text-xs text-red-400">
                  ✕ {h.name}: {h.detail}
                </p>
              ))}
            </StatCard>
            <StatCard label="System health">
              <Badge
                variant="outline"
                className={
                  t.systemStatus === 'healthy'
                    ? 'border-emerald-500/40 text-emerald-400'
                    : t.systemStatus === 'warning'
                      ? 'border-amber-500/40 text-amber-400'
                      : 'border-red-500/40 text-red-400'
                }
              >
                {t.systemStatus}
              </Badge>
            </StatCard>
            <StatCard label="Sync">
              <p className="font-medium">{t.syncStatus ?? '—'}</p>
              <p className="text-xs text-muted-foreground tabular-nums">
                Last sync {formatRelative(t.lastSyncAt)}
              </p>
              {(t.syncQueueDepth ?? 0) > 0 && (
                <p className="text-xs text-amber-400 tabular-nums">{t.syncQueueDepth} queued ops</p>
              )}
              {(t.syncConflictCount ?? 0) > 0 && (
                <p className="text-xs text-red-400 tabular-nums">{t.syncConflictCount} conflicts</p>
              )}
              {t.syncError && (t.syncConflictCount ?? 0) === 0 && (
                <p className="mt-1 text-xs text-red-400 break-words">{t.syncError}</p>
              )}
            </StatCard>
            {canvas && (
              <StatCard label="Canvas">
                <p className="font-mono text-sm tabular-nums">
                  Rev {canvas.revision}
                  {canvas.reportedRevision != null ? ` / seen ${canvas.reportedRevision}` : ''}
                </p>
                {canvas.fpsAvg != null && (
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {canvas.fpsAvg.toFixed(1)} fps avg
                  </p>
                )}
              </StatCard>
            )}
          </div>
        </Section>
      )}

      {t && (t.cpuUsagePct != null || memPct != null || diskPct != null) && (
        <Section title="Resources">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {t.cpuUsagePct != null && (
              <Gauge
                label="CPU"
                icon={<Cpu className="h-3.5 w-3.5" />}
                pct={t.cpuUsagePct}
                detail={[
                  t.loadAvg1m != null && `load ${t.loadAvg1m?.toFixed(2)}`,
                  t.loadAvg5m != null && `/ ${t.loadAvg5m?.toFixed(2)}`,
                  t.loadAvg15m != null && `/ ${t.loadAvg15m?.toFixed(2)}`,
                  t.cpuCores != null && `· ${t.cpuCores} cores`,
                ]
                  .filter(Boolean)
                  .join(' ')}
              />
            )}
            {memPct != null && (
              <Gauge
                label="Memory"
                icon={<MemoryStick className="h-3.5 w-3.5" />}
                pct={memPct}
                detail={`${formatBytes(t?.memoryUsedBytes)} / ${formatBytes(t?.memoryTotalBytes)} used`}
              />
            )}
            {diskPct != null && (
              <Gauge
                label="Storage"
                icon={<HardDrive className="h-3.5 w-3.5" />}
                pct={diskPct}
                detail={`${formatBytes(t?.storageFreeBytes)} free of ${formatBytes(t?.storageTotalBytes)}`}
              />
            )}
          </div>
        </Section>
      )}

      {t && (
        <Collapsible open={versionsOpen} onOpenChange={setVersionsOpen}>
          <Card className="border-border/80 bg-card/60">
            <CollapsibleTrigger
              render={(triggerProps) => (
                <button
                  {...triggerProps}
                  type="button"
                  className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-semibold tracking-wider text-muted-foreground uppercase hover:bg-muted/30"
                >
                  <span className="inline-flex items-center gap-2">
                    <Activity className="h-3.5 w-3.5" />
                    Versions &amp; Dependencies
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 transition-transform ${versionsOpen ? 'rotate-180' : ''}`}
                  />
                </button>
              )}
            />
            <CollapsibleContent>
              <CardContent className="space-y-3 border-t border-border/70 pt-3">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {versionEntries.map(([label, value]) => (
                    <div
                      key={label}
                      className="flex items-center justify-between rounded-md border border-border/60 bg-background/60 px-3 py-1.5 text-xs"
                    >
                      <span className="text-muted-foreground">{label}</span>
                      <span className="font-mono text-foreground">{value}</span>
                    </div>
                  ))}
                </div>
                {t.updateAvailable && (
                  <Alert className="border-sky-500/40 bg-sky-500/10">
                    <AlertDescription className="text-sky-300">
                      Update available → v{t.latestVersion}
                      {t.updateChannel && ` (${t.updateChannel})`}
                    </AlertDescription>
                  </Alert>
                )}
              </CardContent>
            </CollapsibleContent>
          </Card>
        </Collapsible>
      )}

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

      <div className="flex items-center justify-between rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-xs">
        <div className="inline-flex items-center gap-2 text-muted-foreground">
          <RotateCcw className="h-3.5 w-3.5 text-destructive" />
          <span>Need a full hardware power cycle?</span>
        </div>
        <ConfirmActionButton
          action="device_reboot"
          label="Reboot Device"
          variant="destructive"
          confirmTitle="Reboot the device?"
          confirmDescription="The frame will go offline and restart. This may take a minute."
          dispatchState={dispatch}
          onDispatch={dispatchAction}
        />
      </div>

      {confirmUpdate && (
        <AlertDialog open onOpenChange={(open) => { if (!open) setConfirmUpdate(null) }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {confirmUpdate === 'app_update_apply' ? 'Apply the available update?' : 'Roll back the update?'}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {confirmUpdate === 'app_update_apply'
                  ? 'The frame will download and install the update, then restart its app.'
                  : 'The frame will restore its previous app version and runtime.'}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  const action = confirmUpdate
                  setConfirmUpdate(null)
                  void dispatchAction(action)
                }}
              >
                Confirm
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  )
}