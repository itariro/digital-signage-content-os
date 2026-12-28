'use client'

import { useState } from 'react'
import {
  ChevronDown,
  Database,
  Eraser,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Terminal,
  Wrench,
} from 'lucide-react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Spinner } from '@/components/ui/spinner'
import type { InstanceAction } from '@/lib/console/telemetry-types'
import type { DispatchState } from './format'

const CONFIRMATIONS: Partial<Record<InstanceAction, { title: string; description: string }>> = {
  app_restart: {
    title: 'Restart the app?',
    description: 'The frame will be temporarily unavailable while the app restarts.',
  },
  device_reboot: {
    title: 'Reboot the device?',
    description: 'The frame will go offline and restart. This may take a minute.',
  },
  app_update_apply: {
    title: 'Apply the available update?',
    description: 'The frame will download and install the update, then restart its app.',
  },
  app_update_rollback: {
    title: 'Roll back the update?',
    description: 'The frame will restore its previous app version and runtime.',
  },
}

type PendingConfirmation = {
  action: InstanceAction
  payload?: Record<string, unknown>
}

export function FrameCommandToolbar({
  dispatch,
  activeActions,
  updateAvailable,
  onDispatch,
}: {
  dispatch: DispatchState
  activeActions: ReadonlySet<InstanceAction>
  updateAvailable: boolean
  onDispatch: (action: InstanceAction, payload?: Record<string, unknown>) => void
}) {
  const [confirming, setConfirming] = useState<PendingConfirmation | null>(null)

  const sending = (action: InstanceAction) => dispatch[action] === 'sending'
  const busy = (action: InstanceAction) => sending(action) || activeActions.has(action)
  const busyTitle = (action: InstanceAction) =>
    activeActions.has(action) ? 'A command for this action is already queued or running.' : undefined

  function trigger(action: InstanceAction, payload?: Record<string, unknown>) {
    if (CONFIRMATIONS[action]) {
      setConfirming({ action, payload })
      return
    }
    onDispatch(action, payload)
  }

  function confirm() {
    if (!confirming) return
    const pending = confirming
    setConfirming(null)
    onDispatch(pending.action, pending.payload)
  }

  const confirmation = confirming ? CONFIRMATIONS[confirming.action] : null

  return (
    <div role="group" aria-label="Frame commands" className="flex flex-wrap items-center gap-1.5">
      <Button
        type="button"
        size="sm"
        className="h-8 text-xs"
        disabled={busy('sync_now')}
        title={busyTitle('sync_now')}
        onClick={() => trigger('sync_now')}
      >
        {sending('sync_now') ? <Spinner className="mr-1.5 size-3" /> : <RefreshCw className="mr-1.5 size-3.5" aria-hidden />}
        Sync Now
      </Button>

      <DropdownMenu>
        <DropdownMenuTrigger
          render={(triggerProps) => (
            <Button {...triggerProps} type="button" variant="outline" size="sm" className="h-8 text-xs">
              Diagnostics
              <ChevronDown className="ml-1 size-3.5" aria-hidden />
            </Button>
          )}
        />
        <DropdownMenuContent align="start" className="frame-console w-52">
          <DropdownMenuItem
            disabled={busy('app_diagnostics')}
            onClick={() => trigger('app_diagnostics', { fix: false })}
          >
            <Wrench className="size-3.5" aria-hidden />
            Run Diagnostics
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={busy('display_reload')}
            onClick={() => trigger('display_reload')}
          >
            <RotateCw className="size-3.5" aria-hidden />
            Reload Display
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            disabled={busy('db_checkpoint')}
            onClick={() => trigger('db_checkpoint')}
          >
            <Database className="size-3.5" aria-hidden />
            DB Checkpoint
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-8 text-xs"
        disabled={busy('app_diagnostics')}
        title={busyTitle('app_diagnostics')}
        onClick={() => trigger('app_diagnostics', { fix: true })}
      >
        <Wrench className="mr-1.5 size-3.5" aria-hidden />
        Fix &amp; Diagnose
      </Button>

      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-8 text-xs"
        disabled={busy('app_restart')}
        title={busyTitle('app_restart')}
        onClick={() => trigger('app_restart')}
      >
        <RotateCcw className="mr-1.5 size-3.5" aria-hidden />
        Restart App
      </Button>

      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-8 text-xs"
        disabled={busy('fetch_logs')}
        title={busyTitle('fetch_logs')}
        onClick={() => trigger('fetch_logs', { lines: 100 })}
      >
        <Terminal className="mr-1.5 size-3.5" aria-hidden />
        Fetch Logs
      </Button>

      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-8 text-xs"
        disabled={busy('app_update_check')}
        title={busyTitle('app_update_check')}
        onClick={() => trigger('app_update_check')}
      >
        <RefreshCw className="mr-1.5 size-3.5" aria-hidden />
        Check for Update
      </Button>

      <DropdownMenu>
        <DropdownMenuTrigger
          render={(triggerProps) => (
            <Button {...triggerProps} type="button" variant="outline" size="sm" className="h-8 text-xs">
              Updates
              <ChevronDown className="ml-1 size-3.5" aria-hidden />
            </Button>
          )}
        />
        <DropdownMenuContent align="start" className="frame-console w-52">
          <DropdownMenuItem
            disabled={!updateAvailable || busy('app_update_apply')}
            onClick={() => trigger('app_update_apply')}
          >
            Apply Update
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={busy('app_update_rollback')}
            onClick={() => trigger('app_update_rollback')}
          >
            Rollback Update
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-8 text-xs"
        disabled={busy('clear_sync_errors')}
        title={busyTitle('clear_sync_errors')}
        onClick={() => trigger('clear_sync_errors')}
      >
        <Eraser className="mr-1.5 size-3.5" aria-hidden />
        Clear Sync Errors
      </Button>

      <div className="sm:ml-auto">
        <Button
          type="button"
          variant="destructive"
          size="sm"
          className="h-8 border border-destructive/40 text-xs"
          disabled={busy('device_reboot')}
          title={busyTitle('device_reboot')}
          onClick={() => trigger('device_reboot')}
        >
          {sending('device_reboot') ? (
            <Spinner className="mr-1.5 size-3" />
          ) : (
            <RotateCcw className="mr-1.5 size-3.5" aria-hidden />
          )}
          Reboot Device
        </Button>
      </div>

      <AlertDialog open={confirming !== null} onOpenChange={(open) => { if (!open) setConfirming(null) }}>
        <AlertDialogContent className="frame-console">
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmation?.title ?? 'Confirm action'}</AlertDialogTitle>
            <AlertDialogDescription>{confirmation?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirm}>Confirm</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
