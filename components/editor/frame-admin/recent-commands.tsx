'use client'

import { Fragment, useState } from 'react'
import { Check, Copy, MoreHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Spinner } from '@/components/ui/spinner'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import type { InstanceCommandRecord, InstanceCommandStatus } from '@/lib/console/telemetry-types'
import {
  ACTION_LABELS,
  commandDetailText,
  formatDateTime,
  formatRelative,
  isCommandActive,
  type StatusTone,
} from './format'
import { StatusBadge } from './status-badge'

function commandStatusMeta(status: InstanceCommandStatus): { label: string; tone: StatusTone } {
  switch (status) {
    case 'pending':
      return { label: 'Pending', tone: 'warning' }
    case 'running':
      return { label: 'Running', tone: 'info' }
    case 'completed':
      return { label: 'Done', tone: 'success' }
    case 'failed':
      return { label: 'Failed', tone: 'danger' }
    case 'cancelled':
      return { label: 'Cancelled', tone: 'neutral' }
    default:
      return { label: status, tone: 'neutral' }
  }
}

function CommandStatus({ status }: { status: InstanceCommandStatus }) {
  const meta = commandStatusMeta(status)
  return (
    <StatusBadge tone={meta.tone} dot>
      {status === 'running' ? <Spinner className="size-2.5" /> : null}
      {meta.label}
    </StatusBadge>
  )
}

function CommandDetails({ cmd }: { cmd: InstanceCommandRecord }) {
  return (
    <div className="space-y-2.5 text-[11px]">
      <dl className="grid gap-x-4 gap-y-2 text-[11px] sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <dt className="text-muted-foreground">Action key</dt>
          <dd className="font-mono">{cmd.action}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Requested by</dt>
          <dd className="break-all">{cmd.createdBy}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Queued</dt>
          <dd className="tabular-nums">{formatDateTime(cmd.createdAt)}</dd>
        </div>
        {cmd.dispatchedAt ? (
          <div>
            <dt className="text-muted-foreground">Claimed by frame</dt>
            <dd className="tabular-nums">{formatDateTime(cmd.dispatchedAt)}</dd>
          </div>
        ) : null}
        {cmd.deliveredAt ? (
          <div>
            <dt className="text-muted-foreground">Delivered</dt>
            <dd className="tabular-nums">{formatDateTime(cmd.deliveredAt)}</dd>
          </div>
        ) : null}
        {cmd.completedAt ? (
          <div>
            <dt className="text-muted-foreground">Finished</dt>
            <dd className="tabular-nums">{formatDateTime(cmd.completedAt)}</dd>
          </div>
        ) : null}
      </dl>
      {cmd.payload && Object.keys(cmd.payload).length > 0 ? (
        <div>
          <p className="text-muted-foreground">Payload</p>
          <pre className="mt-1 max-h-36 overflow-auto rounded-md border border-border bg-background/60 p-2.5 font-mono text-[11px] whitespace-pre-wrap">
            {JSON.stringify(cmd.payload, null, 2)}
          </pre>
        </div>
      ) : null}
      {cmd.result?.summary ? (
        <p className="break-words text-foreground">
          <span className="text-muted-foreground">Summary: </span>
          {cmd.result.summary}
        </p>
      ) : null}
      {cmd.error ? <p className="break-words text-destructive">{cmd.error}</p> : null}
      {cmd.result?.stderr ? (
        <pre className="max-h-40 overflow-auto rounded-md border border-destructive/40 bg-destructive/10 p-2.5 font-mono text-[11px] whitespace-pre-wrap text-destructive">
          {cmd.result.stderr}
        </pre>
      ) : null}
      {cmd.result?.stdout ? (
        <pre className="max-h-56 overflow-auto rounded-md border border-border bg-background/60 p-2.5 font-mono text-[11px] whitespace-pre-wrap">
          {cmd.result.stdout}
        </pre>
      ) : null}
    </div>
  )
}

export function RecentCommands({
  commands,
  onCancel,
  cancellingId,
}: {
  commands: InstanceCommandRecord[]
  onCancel: (commandId: string) => void
  cancellingId: string | null
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  async function copyLogs(cmd: InstanceCommandRecord) {
    if (!cmd.result?.stdout || typeof navigator === 'undefined' || !navigator.clipboard) return
    try {
      await navigator.clipboard.writeText(cmd.result.stdout)
      setCopiedId(cmd.id)
      window.setTimeout(() => setCopiedId((current) => (current === cmd.id ? null : current)), 1500)
    } catch {
      // Clipboard permission can be denied by the browser; the logs stay visible in details.
    }
  }

  return (
    <section
      aria-labelledby="recent-commands-heading"
      className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-card"
    >
      <header className="flex shrink-0 items-start justify-between gap-2 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <h3 id="recent-commands-heading" className="text-sm font-semibold text-foreground">
            Recent Commands
          </h3>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            History of executed actions and system updates
          </p>
        </div>
        <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
          {commands.length} {commands.length === 1 ? 'command' : 'commands'}
        </span>
      </header>

      {commands.length === 0 ? (
        <p className="px-4 py-6 text-xs text-muted-foreground">No commands dispatched yet.</p>
      ) : (
        <Table className="text-xs">
          <TableHeader>
            <TableRow className="border-border hover:bg-transparent">
              <TableHead className="h-8 pl-4 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                Command
              </TableHead>
              <TableHead className="hidden h-8 text-[10px] font-medium uppercase tracking-wider text-muted-foreground md:table-cell">
                Details
              </TableHead>
              <TableHead className="h-8 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                Status
              </TableHead>
              <TableHead className="h-8 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                Timestamp
              </TableHead>
              <TableHead className="h-8 pr-4 text-right text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                Action
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {commands.map((cmd) => {
              const label = ACTION_LABELS[cmd.action] ?? cmd.action
              const detail = commandDetailText(cmd)
              const expanded = expandedId === cmd.id
              const hasLogs = cmd.action === 'fetch_logs' && cmd.status === 'completed' && Boolean(cmd.result?.stdout)
              const active = isCommandActive(cmd.status)
              return (
                <Fragment key={cmd.id}>
                  <TableRow className="border-border/70 hover:bg-muted/30">
                    <TableCell className="py-2 pl-4 align-top whitespace-normal">
                      <span className="block text-xs font-medium leading-snug text-foreground">{label}</span>
                      <span className="mt-0.5 block truncate text-[11px] text-muted-foreground md:hidden">
                        {detail}
                      </span>
                    </TableCell>
                    <TableCell className="hidden max-w-[16rem] py-2 align-top whitespace-normal text-[11px] leading-snug text-muted-foreground md:table-cell">
                      <span className="line-clamp-2" title={detail}>
                        {detail}
                      </span>
                    </TableCell>
                    <TableCell className="py-2 align-top">
                      <CommandStatus status={cmd.status} />
                    </TableCell>
                    <TableCell className="py-2 align-top text-[11px] tabular-nums text-muted-foreground">
                      <time dateTime={cmd.createdAt} title={formatDateTime(cmd.createdAt)}>
                        {formatRelative(cmd.createdAt)}
                      </time>
                    </TableCell>
                    <TableCell className="py-1.5 pr-3 align-top text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={(triggerProps) => (
                            <Button
                              {...triggerProps}
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Actions for ${label} command`}
                              className="h-7 w-7 text-muted-foreground hover:text-foreground"
                            >
                              <MoreHorizontal className="size-4" aria-hidden />
                            </Button>
                          )}
                        />
                        <DropdownMenuContent align="end" className="frame-console w-48">
                          <div className="px-1.5 py-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                            {label}
                          </div>
                          <DropdownMenuItem onClick={() => setExpandedId(expanded ? null : cmd.id)}>
                            {expanded ? 'Hide details' : 'View details'}
                          </DropdownMenuItem>
                          {hasLogs ? (
                            <DropdownMenuItem onClick={() => void copyLogs(cmd)}>
                              {copiedId === cmd.id ? (
                                <Check className="size-3.5" aria-hidden />
                              ) : (
                                <Copy className="size-3.5" aria-hidden />
                              )}
                              {copiedId === cmd.id ? 'Copied logs' : 'Copy logs'}
                            </DropdownMenuItem>
                          ) : null}
                          {active ? (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                disabled={cancellingId === cmd.id}
                                onClick={() => onCancel(cmd.id)}
                              >
                                {cancellingId === cmd.id ? 'Cancelling…' : 'Cancel command'}
                              </DropdownMenuItem>
                            </>
                          ) : null}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                  {expanded ? (
                    <TableRow className="border-border/70 bg-muted/20 hover:bg-muted/20">
                      <TableCell colSpan={5} className="px-4 py-3 whitespace-normal">
                        <CommandDetails cmd={cmd} />
                      </TableCell>
                    </TableRow>
                  ) : null}
                </Fragment>
              )
            })}
          </TableBody>
        </Table>
      )}
    </section>
  )
}
