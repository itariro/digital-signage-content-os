'use client'

import { useMemo, useState } from 'react'
import useSWR from 'swr'
import { Copy, ExternalLink, Monitor, Pencil, Plus, Search, Trash2, Wrench } from 'lucide-react'
import { toast } from 'sonner'
import { EditorButton } from './controls'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import type { FrameOutputSummary } from '@/lib/frame-output'
import { Input } from '@/components/ui/input'
import { FrameFormDialog, emptyFrameForm, type FrameFormState } from './frame-form-dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { fetchFrames, filterFrameDirectory, summarizeFrameDirectory, type Frame, type FrameDirectoryFilter } from '@/lib/frame-directory'
import { displayLinkEndpoint, fetchFreshDisplayLink } from '@/lib/display-link'
import { directoryOutputLine, enrollmentSummaryLine } from './frame-output-format'
import { FrameCard } from './frame-card'
import { useAlertConfirmation } from '@/components/ui/use-alert-confirmation'

export { fetchFrames } from '@/lib/frame-directory'
export type { Frame, FrameType, FrameWall } from '@/lib/frame-directory'

function isLiveCanvasOutput(output: FrameOutputSummary): boolean {
  return output.mode === 'canvas' || output.mode === 'identify'
}

const FILTERS: { id: FrameDirectoryFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'physical', label: 'Physical' },
  { id: 'virtual', label: 'Virtual' },
  { id: 'walls', label: 'Walls' },
]

export function FrameSwitcher({
  currentFrameId,
  singleFrame = false,
  localNowMs = Date.now(),
  canvasNowMs,
  onSelectFrame,
}: {
  singleFrame?: boolean
  localNowMs?: number
  canvasNowMs?: number
  currentFrameId: string
  onSelectFrame: (id: string) => boolean
}) {
  const { data, error, isLoading, mutate } = useSWR<Frame[]>('/api/frames', fetchFrames, {
    revalidateOnFocus: true,
    refreshInterval: singleFrame ? 10_000 : 0,
  })
  const frames = Array.isArray(data) ? data : []
  const counts = summarizeFrameDirectory(frames)
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<FrameFormState | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<FrameDirectoryFilter>('all')
  const { requestConfirmation, confirmationDialog } = useAlertConfirmation()
  const { frames: directoryFrames, attentionFrames } = useMemo(
    () => filterFrameDirectory(frames, filter, query),
    [frames, filter, query],
  )

  const currentName = singleFrame ? undefined : frames.find((frame) => frame.id === currentFrameId)?.name

  async function saveFrame() {
    if (!editing) return
    setBusy(true)
    setMessage('')
    try {
      const isNew = !frames.some((frame) => frame.id === editing.id)
      const response = await fetch('/api/frames', {
        method: isNew ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editing),
      })
      if (!response.ok) {
        setMessage(await responseError(response))
        return
      }
      setEditing(null)
      await mutate()
    } catch {
      setMessage('Could not save frame. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  function removeFrame(frame: Frame) {
    if (frame.type !== 'virtual' && frame.needsAttention !== 'revoked') {
      toast.error('Revoke enrolled frames from Frame administration')
      return
    }
    requestConfirmation({
      title: `Remove frame “${frame.id}”?`,
      description: 'This removes the frame record from the directory.',
      confirmLabel: 'Remove frame',
      destructive: true,
      onConfirm: async () => {
        setBusy(true)
        try {
          const response = await fetch(`/api/frames?id=${encodeURIComponent(frame.id)}`, { method: 'DELETE' })
          if (!response.ok) {
            toast.error(await responseError(response))
            return
          }
          await mutate()
          toast.success('Frame removed')
        } catch {
          toast.error('Could not remove frame. Check your connection and try again.')
        } finally {
          setBusy(false)
        }
      }
    })
  }

  async function repairFrame(frame: Frame) {
    setBusy(true)
    try {
      const response = await fetch('/api/frames', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: frame.id,
          name: frame.name,
          resolutionWidth: frame.resolutionWidth,
          resolutionHeight: frame.resolutionHeight,
        }),
      })
      if (!response.ok) {
        toast.error(await responseError(response))
        return
      }
      await mutate()
      toast.success('Frame record restored')
    } catch {
      toast.error('Could not restore the frame record. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  async function copyFrameUrl(frame: Frame) {
    try {
      const urlPromise = fetchFreshDisplayLink(frame.id).then((fresh) =>
        new URL(fresh, window.location.origin).toString(),
      )
      if (typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard?.write === 'function') {
        const blobPromise = urlPromise.then((value) => new Blob([value], { type: 'text/plain' }))
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blobPromise })])
      } else {
        await navigator.clipboard.writeText(await urlPromise)
      }
      toast.success('Frame URL copied')
    } catch {
      toast.error('Could not copy the frame URL')
    }
  }

  async function responseError(response: Response) {
    const result: unknown = await response.json().catch(() => null)
    if (result && typeof result === 'object' && 'error' in result && typeof result.error === 'string') {
      return result.error
    }
    return `Request failed (HTTP ${response.status})`
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) void mutate()
      }}
    >
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={`Frames ${frames.length}`}
            className="h-8 gap-2 bg-transparent px-2.5 text-xs font-medium"
          />
        }
      >
        <Monitor className="size-4 text-primary" aria-hidden />
        <span className="hidden max-w-32 truncate sm:inline">{currentName ?? 'Frames'}</span>
        <Badge variant="secondary" className="px-1.5 py-0 text-[10px] tabular-nums">{frames.length}</Badge>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className="max-h-[min(82dvh,52rem)] w-[min(94dvw,28rem)] gap-0 overflow-hidden p-0">
        <div className="flex min-h-0 flex-col">
          <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold">Frame directory <span className="font-normal text-muted-foreground">({frames.length})</span></p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {singleFrame ? 'This screen manages only the home frame.' : 'Choose a frame to edit or manage its display.'}
              </p>
            </div>
            {!singleFrame && (
              <EditorButton
                type="button"
                variant="primary"
                className="min-h-10 shrink-0 px-3 text-xs font-semibold"
                onClick={() => { setEditing(emptyFrameForm()); setMessage('') }}
              >
                <Plus className="size-4" aria-hidden />
                Add frame
              </EditorButton>
            )}
          </div>

          <div className="flex flex-col gap-3 border-b border-border px-4 py-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search frames by name, ID or wall"
                aria-label="Search frames"
                className="h-10 pl-9"
              />
            </div>
            <div role="group" aria-label="Filter frames" className="flex flex-wrap gap-1">
              {FILTERS.map((item) => {
                const active = filter === item.id
                const count = item.id === 'all'
                  ? frames.length
                  : item.id === 'physical'
                    ? counts.physical
                    : item.id === 'virtual'
                    ? counts.virtual
                      : frames.filter((frame) => frame.wall).length
                return (
                  <Button
                    key={item.id}
                    type="button"
                    variant={active ? 'secondary' : 'ghost'}
                    aria-pressed={active}
                    onClick={() => setFilter(item.id)}
                    className="min-h-10 gap-1.5 px-3 text-xs"
                  >
                    {item.label}
                    <span className="font-mono text-[10px] tabular-nums text-muted-foreground">{count}</span>
                  </Button>
                )
              })}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
            {isLoading ? (
              <p role="status" className="py-8 text-center text-sm text-muted-foreground">Loading frames…</p>
            ) : error ? (
              <div className="flex flex-col items-center gap-2 py-8 text-center">
                <p role="alert" className="text-sm text-destructive">{error instanceof Error ? error.message : 'Frames are unavailable.'}</p>
                <Button type="button" variant="outline" className="min-h-10" onClick={() => void mutate()}>
                  Try again
                </Button>
              </div>
            ) : frames.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">No frames yet. Add a frame to get started.</p>
            ) : (
              <div className="flex flex-col gap-4">
                {attentionFrames.length > 0 && (
                  <section aria-label="Needs attention">
                    <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Needs attention</h3>
                    <div className="flex flex-col gap-3">
                      {attentionFrames.map((frame) => (
                        <FrameCard
                          key={frame.id}
                          frame={frame}
                          size="M"
                          telemetry={frame.output ? <p>{directoryOutputLine(frame.output, canvasNowMs)}</p> : undefined}
                          actions={
                            frame.needsAttention === 'missing-document' ? (
                              <Button type="button" variant="outline" className="min-h-10 gap-1.5" disabled={busy} onClick={() => void repairFrame(frame)}>
                                <Wrench className="size-3.5" aria-hidden />
                                Restore frame record
                              </Button>
                            ) : (
                              <Button type="button" variant="destructive" className="min-h-10 gap-1.5" disabled={busy} onClick={() => removeFrame(frame)}>
                                <Trash2 className="size-3.5" aria-hidden />
                                Remove
                              </Button>
                            )
                          }
                        />
                      ))}
                    </div>
                  </section>
                )}

                {directoryFrames.length > 0 ? (
                  <section aria-label="Frames">
                    {attentionFrames.length > 0 && <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Frames</h3>}
                    <div className="flex flex-col gap-3">
                      {directoryFrames.map((frame) => (
                        <FrameCard
                          key={frame.id}
                          frame={frame}
                          size="M"
                          compact
                          selected={frame.id === currentFrameId}
                          showOutputLine={false}
                          telemetry={frame.output || (frame.id === currentFrameId && frame.enrollment) ? (
                            <>
                              {frame.output ? <p>{directoryOutputLine(frame.output, canvasNowMs)}</p> : null}
                              {frame.id === currentFrameId && frame.enrollment ? (
                                <p>{enrollmentSummaryLine(frame.enrollment, localNowMs)}</p>
                              ) : null}
                              {frame.output && isLiveCanvasOutput(frame.output) ? (
                                <p>Local layout is overridden while the canvas is active.</p>
                              ) : null}
                            </>
                          ) : undefined}
                          actions={
                            <>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                className="shrink-0 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11"
                                aria-label={`Copy ${frame.name} URL`}
                                onClick={() => void copyFrameUrl(frame)}
                              >
                                <Copy className="size-4" aria-hidden />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                className="shrink-0 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11"
                                aria-label={`Edit ${frame.name}`}
                                onClick={() => setEditing({
                                  id: frame.id,
                                  name: frame.name,
                                  resolutionWidth: String(frame.resolutionWidth),
                                  resolutionHeight: String(frame.resolutionHeight),
                                  screenWidthMm: frame.screenWidthMm ? String(frame.screenWidthMm) : '',
                                  screenHeightMm: frame.screenHeightMm ? String(frame.screenHeightMm) : '',
                                })}
                              >
                                <Pencil className="size-4" aria-hidden />
                              </Button>
                              {frame.id !== 'home' && frame.type === 'virtual' && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-xs"
                                  className="shrink-0 hover:text-destructive [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11"
                                  aria-label={`Remove ${frame.name}`}
                                  disabled={busy}
                                  onClick={() => removeFrame(frame)}
                                >
                                  <Trash2 className="size-4" aria-hidden />
                                </Button>
                              )}
                              <a
                                href={displayLinkEndpoint(frame.id, { redirect: true })}
                                target="_blank"
                                rel="noreferrer"
                                aria-label={`Open ${frame.name}`}
                                className={`${buttonVariants({ variant: 'ghost', size: 'icon-xs' })} shrink-0 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11`}
                              >
                                <ExternalLink className="size-4" aria-hidden />
                              </a>
                            </>
                          }
                          onSelect={() => {
                            if (onSelectFrame(frame.id)) setOpen(false)
                          }}
                        />
                      ))}
                    </div>
                  </section>
                ) : attentionFrames.length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">
                    {query || filter !== 'all' ? 'No frames match this search or filter.' : 'No frames are available.'}
                  </p>
                ) : null}
              </div>
            )}
          </div>

          <div className="border-t border-border px-4 py-2 text-[11px] text-muted-foreground">
            Frame URLs use <code className="text-foreground">/frame/&lt;id&gt;</code>. Physical frames are removed from administration, not from the directory.
          </div>
        </div>
      </PopoverContent>
      <FrameFormDialog
        open={editing !== null}
        value={editing ?? emptyFrameForm()}
        existingFrame={Boolean(editing && frames.some((frame) => frame.id === editing.id))}
        message={message}
        busy={busy}
        onOpenChange={(next) => !next && setEditing(null)}
        onChange={setEditing}
        onSave={() => void saveFrame()}
      />
      {confirmationDialog}
    </Popover>
  )
}
