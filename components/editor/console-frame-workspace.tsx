'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import useSWR, { mutate as mutateCache } from 'swr'
import {
  ArrowRight,
  Check,
  Copy,
  ExternalLink,
  GalleryVerticalEnd,
  LayoutTemplate,
  MonitorPlay,
  RefreshCw,
  PanelRight,
  Settings2,
  SlidersHorizontal,
  CalendarClock,
} from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { fetchFrames, type Frame } from './frame-switcher'
import { frameStatus } from './frame-card'
import { FrameDirectoryPane, type DirectoryFilter, type FrameGroup } from './workspace/frame-directory-pane'
import { FramePreview } from './workspace/frame-preview'
import { ResizeHandle, usePaneWidth, type PaneLimits } from './workspace/resizable-pane'
import { FrameAdminPanel } from './frame-admin-panel'
import { SchedulePanel } from './schedule-panel'
import { StatusBadge } from './frame-admin/status-badge'
import { useNow } from '@/hooks/use-now'
import type { FrameStore, FrameSchedule } from '@/lib/types'
import { displayLinkEndpoint, fetchFreshDisplayLink } from '@/lib/display-link'
import { cn } from '@/lib/utils'

export type ConsoleWorkspacePanel = 'layouts' | 'albums' | 'schedule' | 'experiences'

export type ConsoleFrameWorkspaceProps = {
  initialPanel?: 'frames' | null
  onEditFrame?: (id: string, panel?: ConsoleWorkspacePanel) => void
  onOpenArranger?: (frameId?: string) => void
}

type WorkspaceTab = 'layout' | 'schedule' | 'albums'
const SCROLL_KEY = 'mural.console-workspace.scroll'
const SELECTED_KEY = 'mural.console-workspace.frame'
const TAB_KEY = 'mural.console-workspace.tab'

const DIRECTORY_PANE: PaneLimits = { initial: 264, min: 200, max: 440 }
const DETAILS_PANE: PaneLimits = { initial: 288, min: 240, max: 480 }

const TABS: { id: WorkspaceTab; label: string; icon: typeof LayoutTemplate }[] = [
  { id: 'layout', label: 'Layout', icon: LayoutTemplate },
  { id: 'schedule', label: 'Schedule', icon: CalendarClock },
  { id: 'albums', label: 'Albums', icon: GalleryVerticalEnd },
]

function frameType(frame: Frame): 'physical' | 'virtual' | 'pending' | 'local' {
  if (frame.type) return frame.type
  return frame.id === 'home' ? 'local' : 'virtual'
}

async function fetchStore(url: string): Promise<FrameStore> {
  const response = await fetch(url, { credentials: 'include', cache: 'no-store' })
  if (!response.ok) throw new Error(`Could not load frame content (HTTP ${response.status})`)
  return response.json() as Promise<FrameStore>
}

// Storage can be unavailable in privacy modes; restoring the view is best effort.
function remember(key: string, value: string) {
  try {
    window.sessionStorage.setItem(key, value)
  } catch {}
}

function recall(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key)
  } catch {
    return null
  }
}

function CopyButton({ frameId }: { frameId: string }) {
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)
  const [manualUrl, setManualUrl] = useState('')
  const activeFrameRef = useRef(frameId)
  useEffect(() => {
    activeFrameRef.current = frameId
    setCopied(false)
    setFailed(false)
    setManualUrl('')
  }, [frameId])
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="min-h-10 gap-1.5 text-xs"
        onClick={async () => {
          setFailed(false)
          setManualUrl('')
          const urlPromise = fetchFreshDisplayLink(frameId).then((fresh) =>
            new URL(fresh, window.location.origin).toString(),
          )
          try {
            if (typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard?.write === 'function') {
              const blobPromise = urlPromise.then((value) => new Blob([value], { type: 'text/plain' }))
              await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blobPromise })])
            } else {
              await navigator.clipboard.writeText(await urlPromise)
            }
            if (activeFrameRef.current !== frameId) return
            setCopied(true)
            window.setTimeout(() => setCopied(false), 1500)
          } catch {
            if (activeFrameRef.current !== frameId) return
            setFailed(true)
            setManualUrl(await urlPromise.catch(() => ''))
          }
        }}
      >
        {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
        {copied ? 'Copied' : failed ? 'Copy failed' : 'Copy URL'}
      </Button>
      {failed && manualUrl && (
        <Input
          readOnly
          autoFocus
          aria-label="Display link"
          value={manualUrl}
          onFocus={(event) => event.currentTarget.select()}
          className="h-8 font-mono text-[10px]"
        />
      )}
    </div>
  )
}

function wallTag(frame: Frame) {
  if (!frame.wall) return null
  return `${frame.wall.name} · R${frame.wall.row} C${frame.wall.col}`
}

export function ConsoleFrameWorkspace({
  initialPanel = null,
  onEditFrame,
  onOpenArranger,
}: ConsoleFrameWorkspaceProps) {
  const { data, error, isLoading, mutate } = useSWR<Frame[]>('/api/frames', fetchFrames, {
    revalidateOnFocus: true,
    refreshInterval: 30_000,
  })
  const now = useNow()
  const frames = useMemo(() => (Array.isArray(data) ? data : []), [data])

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<DirectoryFilter>('all')
  const [directoryWidth, resizeDirectory] = usePaneWidth('mural.workspace.directory-width', DIRECTORY_PANE)
  const [detailsWidth, resizeDetails] = usePaneWidth('mural.workspace.details-width', DETAILS_PANE)
  const [detailsOpen, setDetailsOpen] = useState(true)
  const [tab, setTab] = useState<WorkspaceTab>('layout')
  const [adminOpen, setAdminOpen] = useState(initialPanel === 'frames')
  const [adminSelectedId, setAdminSelectedId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const scrollRef = useRef<HTMLDivElement>(null)
  const restoredRef = useRef(false)

  const selected = frames.find((frame) => frame.id === selectedId) ?? frames[0] ?? null

  const visibleFrames = useMemo(() => {
    const search = query.trim().toLowerCase()
    return frames.filter((frame) => {
      const type = frameType(frame)
      const matchesSearch =
        !search ||
        frame.name.toLowerCase().includes(search) ||
        frame.id.toLowerCase().includes(search) ||
        (frame.layoutName ?? '').toLowerCase().includes(search) ||
        (frame.wall?.name ?? '').toLowerCase().includes(search)
      const matchesFilter =
        filter === 'all' ||
        (filter === 'physical' && type === 'physical') ||
        (filter === 'virtual' && (type === 'virtual' || type === 'local')) ||
        (filter === 'walls' && Boolean(frame.wall))
      return matchesSearch && matchesFilter
    })
  }, [frames, query, filter])

  const groups = useMemo<FrameGroup[]>(() => {
    const standalone: Frame[] = []
    const walls = new Map<string, { id: string; name: string; state: string | null; frames: Frame[] }>()
    for (const frame of visibleFrames) {
      if (!frame.wall) {
        standalone.push(frame)
        continue
      }
      const wall = walls.get(frame.wall.id)
      if (wall) wall.frames.push(frame)
      else walls.set(frame.wall.id, { id: frame.wall.id, name: frame.wall.name, state: frame.wall.state, frames: [frame] })
    }
    const ordered: FrameGroup[] = Array.from(walls.values())
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((wall) => ({
        key: `wall:${wall.id}`,
        title: wall.name,
        state: wall.state,
        frames: wall.frames.toSorted((a, b) => (a.wall?.row ?? 0) - (b.wall?.row ?? 0) || (a.wall?.col ?? 0) - (b.wall?.col ?? 0)),
      }))
    if (standalone.length > 0) {
      ordered.push({ key: 'standalone', title: 'Frames', state: null, frames: standalone })
    }
    return ordered
  }, [visibleFrames])

  useLayoutEffect(() => {
    if (restoredRef.current || isLoading || !data) return
    restoredRef.current = true
    setSelectedId(recall(SELECTED_KEY))
    const savedTab = TABS.find((item) => item.id === recall(TAB_KEY))
    if (savedTab) setTab(savedTab.id)
    if (scrollRef.current) scrollRef.current.scrollTop = Number(recall(SCROLL_KEY)) || 0
  }, [isLoading, data])

  function selectFrame(id: string) {
    setSelectedId(id)
    setMessage('')
    remember(SELECTED_KEY, id)
  }

  function selectTab(id: WorkspaceTab) {
    setTab(id)
    remember(TAB_KEY, id)
  }

  const storeKey = selected ? `/api/store?frame=${encodeURIComponent(selected.id)}` : null
  const {
    data: selectedStore,
    error: storeError,
    mutate: mutateStore,
  } = useSWR<FrameStore>(storeKey, fetchStore, { revalidateOnFocus: false })

  async function assignLayout(layoutId: string) {
    if (!selected || busy) return
    setBusy(true)
    setMessage('')
    try {
      const response = await fetch('/api/frames', {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: selected.id, layoutId: layoutId || null }),
      })
      if (!response.ok) throw new Error(`Could not assign layout (HTTP ${response.status})`)
      await Promise.all([mutate(), mutateStore()])
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not assign layout')
    } finally {
      setBusy(false)
    }
  }

  async function saveSchedule(next: FrameSchedule) {
    if (!selected) return
    const targetId = selected.id
    const targetStoreKey = `/api/store?frame=${encodeURIComponent(targetId)}`
    const response = await fetch(`/api/schedule?frame=${encodeURIComponent(targetId)}`, {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(next),
    })
    if (!response.ok) {
      const json = await response.json().catch(() => ({}))
      throw new Error((json as { error?: string }).error ?? `Could not save schedule (HTTP ${response.status})`)
    }
    const json = (await response.json().catch(() => ({}))) as { store?: FrameStore }
    if (json.store) await mutateCache(targetStoreKey, json.store, { revalidate: false })
    await mutate()
  }

  function editFrame(frameId: string, panel?: ConsoleWorkspacePanel) {
    if (onEditFrame) onEditFrame(frameId, panel)
    else if (typeof window !== 'undefined') {
      window.location.assign(`/?frame=${encodeURIComponent(frameId)}${panel ? `&panel=${panel}` : ''}`)
    }
  }

  function openAdministration(frameId?: string | null) {
    // Administration only knows enrolled devices. Passing a virtual frame id
    // would make the fleet dashboard silently switch to a different device.
    const target = frameId ? frames.find((frame) => frame.id === frameId) ?? null : null
    setAdminSelectedId(target && frameType(target) === 'physical' ? target.id : null)
    setAdminOpen(true)
  }

  const adminButton = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="min-h-8 gap-1.5 text-xs"
      onClick={() => openAdministration(null)}
    >
      <Settings2 className="size-3.5" aria-hidden />
      Frame administration
    </Button>
  )

  const adminDialog = (
    <Dialog
      open={adminOpen}
      onOpenChange={(open) => {
        setAdminOpen(open)
        if (!open) setAdminSelectedId(null)
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="flex h-[min(900px,calc(100dvh-2rem))] w-full max-w-6xl grid-rows-none flex-col gap-0 overflow-hidden p-0 sm:max-w-6xl"
      >
        <DialogHeader className="flex shrink-0 flex-row items-center justify-between gap-2 border-b border-border p-3">
          <div className="min-w-0">
            <DialogTitle className="text-sm font-semibold">Frame administration</DialogTitle>
            <DialogDescription className="truncate font-mono text-xs text-muted-foreground">
              {adminSelectedId ?? 'Enrolled devices and enrollment'}
            </DialogDescription>
          </div>
          <DialogClose
            render={
              <Button type="button" variant="outline" />
            }
          >
            Back to workspace
          </DialogClose>
        </DialogHeader>
        <div className="min-h-0 flex-1">
          <FrameAdminPanel initialSelectedId={adminSelectedId} />
        </div>
      </DialogContent>
    </Dialog>
  )

  if (isLoading && !data) {
    return (
      <div className="flex h-full min-h-0 flex-col bg-background text-foreground">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <h2 className="text-base font-semibold">Frame workspace</h2>
          {adminButton}
        </header>
        <div className="flex flex-1 flex-col gap-3 p-4" role="status" aria-label="Loading frames">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {[0, 1, 2, 3, 4, 5].map((index) => (
              <Skeleton key={index} className="h-36 rounded-lg bg-muted" />
            ))}
          </div>
        </div>
        {adminDialog}
      </div>
    )
  }

  if (error && !data) {
    return (
      <div className="flex h-full min-h-0 flex-col bg-background text-foreground">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <h2 className="text-base font-semibold">Frame workspace</h2>
          {adminButton}
        </header>
        <div className="flex flex-1 min-h-64 flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-sm text-muted-foreground">Could not load the frame directory.</p>
          <Button variant="outline" className="min-h-10" onClick={() => void mutate()}>
            <RefreshCw className="mr-2 size-4" aria-hidden />
            Retry
          </Button>
        </div>
        {adminDialog}
      </div>
    )
  }

  if (frames.length === 0) {
    return (
      <div className="flex h-full min-h-0 flex-col bg-background text-foreground">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <h2 className="text-base font-semibold">Frame workspace</h2>
          {adminButton}
        </header>
        <div className="flex flex-1 min-h-64 flex-col items-center justify-center gap-2 p-6 text-center">
          <p className="text-sm font-semibold text-foreground">No frames found</p>
          <p className="text-xs text-muted-foreground">Use Frame administration to issue an enrollment code.</p>
        </div>
        {adminDialog}
      </div>
    )
  }

  if (!selected) return null
  const type = frameType(selected)
  const status = frameStatus(selected)
  const wallLive = selected.output?.mode === 'canvas' || selected.output?.mode === 'identify'

  return (
    <div className="flex h-full min-h-0 flex-col bg-background text-foreground">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div className="flex min-w-0 items-baseline gap-2">
          <h2 className="text-base font-semibold">Frame workspace</h2>
          <p className="text-xs text-muted-foreground">
            {visibleFrames.length === frames.length ? `${frames.length} frames` : `${visibleFrames.length} of ${frames.length} frames`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {adminButton}
          <Button type="button" variant={detailsOpen ? 'secondary' : 'outline'} size="sm" aria-pressed={detailsOpen} className="min-h-8 gap-1.5 text-xs" onClick={() => setDetailsOpen((open) => !open)}>
            <PanelRight className="size-3.5" aria-hidden />
            Details
          </Button>
        </div>
      </header>

      {message && (
        <div className="px-3 pt-2">
          <Alert variant="destructive" className="border-destructive/40 bg-destructive/10">
            <AlertDescription className="text-xs">{message}</AlertDescription>
          </Alert>
        </div>
      )}

      <div className="flex min-h-0 flex-1 overflow-x-auto">
        <nav aria-label="Frame directory" className="flex shrink-0 flex-col" style={{ width: directoryWidth }}>
          <FrameDirectoryPane
            groups={groups}
            selectedId={selected.id}
            query={query}
            filter={filter}
            listRef={scrollRef}
            onQuery={setQuery}
            onFilter={setFilter}
            onSelect={selectFrame}
            onOpenEditor={(id) => editFrame(id)}
            onOpenArranger={onOpenArranger}
            onScroll={(event) => remember(SCROLL_KEY, String(event.currentTarget.scrollTop))}
          />
        </nav>
        <ResizeHandle label="Resize frame directory" width={directoryWidth} limits={DIRECTORY_PANE} direction={1} onResize={resizeDirectory} />

        <section aria-label="Selected frame" className="flex min-w-80 flex-1 flex-col">
          <header className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <h2 className="truncate text-lg font-semibold">{selected.name}</h2>
              <StatusBadge tone={status.tone} dot>
                {status.label}
              </StatusBadge>
            </div>
            <Button type="button" size="sm" className="min-h-8 shrink-0 gap-1.5 text-xs" onClick={() => editFrame(selected.id)}>
              Open editor
              <ArrowRight className="size-3.5" aria-hidden />
            </Button>
          </header>

          <div role="tablist" aria-label="Selected frame sections" className="flex shrink-0 gap-4 border-b border-border px-4">
            {TABS.map((item) => {
              const Icon = item.icon
              const active = tab === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls={`workspace-tab-${item.id}`}
                  id={`workspace-tab-trigger-${item.id}`}
                  onClick={() => selectTab(item.id)}
                  className={cn(
                    'flex min-h-10 items-center gap-1.5 border-b-2 px-1 text-xs font-medium transition-colors',
                    active ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Icon className="size-3.5" aria-hidden />
                  {item.label}
                </button>
              )
            })}
          </div>

          <div id={`workspace-tab-${tab}`} role="tabpanel" aria-labelledby={`workspace-tab-trigger-${tab}`} className="min-h-0 flex-1 overflow-hidden">
              {tab === 'layout' && (
                <div className="flex h-full min-h-0">
                  <div className="flex min-w-0 flex-1 flex-col gap-2 bg-muted/30 p-4">
                    {wallLive && <p className="text-center text-xs text-muted-foreground">A wall is live on this frame. This preview shows its own layout.</p>}
                    {storeError ? (
                      <p className="text-xs text-muted-foreground">Could not load this frame&apos;s preview.</p>
                    ) : !selectedStore ? (
                      <Skeleton className="mx-auto aspect-[9/16] h-full rounded-lg bg-muted" />
                    ) : (
                      <FramePreview key={selected.id} store={selectedStore} now={now} timezone={selected.timezone} showingId={selected.output?.mode === 'local' ? selected.output.layoutId : null} />
                    )}
                  </div>
                  <div className="flex w-52 shrink-0 flex-col gap-3 overflow-y-auto border-l border-border p-3">
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Layouts belong to this frame. Choose the fallback layout used outside scheduled slots and wall
                    takeovers.
                  </p>
                  <div className="flex flex-col gap-1.5">
                    {selected.layouts.length === 0 ? (
                      <p className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
                        This frame has no layouts yet.
                      </p>
                    ) : (
                      selected.layouts.map((layout) => {
                        const active = selected.layoutId === layout.id
                        return (
                          <button
                            key={layout.id}
                            type="button"
                            aria-pressed={active}
                            disabled={busy}
                            onClick={() => void assignLayout(layout.id)}
                            className={cn(
                              'flex min-h-10 items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors',
                              active
                                ? 'border-primary bg-primary/10 text-foreground'
                                : 'border-border bg-card text-muted-foreground hover:text-foreground',
                            )}
                          >
                            <span className="truncate font-medium">{layout.name}</span>
                            {active && <Check className="size-3.5 shrink-0 text-primary" aria-hidden />}
                          </button>
                        )
                      })
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-10 text-xs"
                    onClick={() => editFrame(selected.id, 'layouts')}
                  >
                    <LayoutTemplate className="mr-1.5 size-3.5" aria-hidden />
                    Edit layouts
                  </Button>
                  </div>
                </div>
              )}

              {tab === 'albums' && (
                <div className="h-full max-w-2xl overflow-y-auto p-4 flex flex-col gap-3">
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Albums belong to this frame and feed its layouts.
                  </p>
                  <div className="flex flex-col gap-1.5">
                    {(selected.albums ?? []).length === 0 ? (
                      <p className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
                        This frame has no albums yet.
                      </p>
                    ) : (
                      (selected.albums ?? []).map((album) => (
                        <div
                          key={album.id}
                          className="flex min-h-10 items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs"
                        >
                          <span className="truncate font-medium text-foreground">{album.name}</span>
                          {album.theme && (
                            <Badge variant="secondary" className="text-[10px]">
                              {album.theme}
                            </Badge>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-10 text-xs"
                    onClick={() => editFrame(selected.id, 'albums')}
                  >
                    <GalleryVerticalEnd className="mr-1.5 size-3.5" aria-hidden />
                    Edit albums
                  </Button>
                </div>
              )}

              {tab === 'schedule' && (
                <div className="h-full overflow-y-auto overscroll-contain">
                  {storeError ? (
                    <p className="p-3 text-xs text-muted-foreground">Could not load this frame&apos;s schedule.</p>
                  ) : !selectedStore ? (
                    <div className="flex flex-col gap-2 p-3" role="status" aria-label="Loading schedule">
                      <Skeleton className="h-20 rounded-lg bg-muted" />
                      <Skeleton className="h-32 rounded-lg bg-muted" />
                    </div>
                  ) : (
                    <SchedulePanel
                      schedule={selectedStore.schedule}
                      layouts={selectedStore.layouts}
                      activeId={selectedStore.activeId}
                      now={now}
                      timezone={selected.hostTimezone ?? undefined}
                      experiences={selectedStore.experiences}
                      frameId={selected.id}
                      frameName={selected.name}
                      layoutName={selected.layoutName ?? undefined}
                      frames={frames}
                      output={selected.output ?? null}
                      onSave={saveSchedule}
                      onOpenExperiences={() => editFrame(selected.id, 'experiences')}
                      embedded
                    />
                  )}
                </div>
              )}

          </div>
        </section>

        {detailsOpen && (
          <>
            <ResizeHandle label="Resize details" width={detailsWidth} limits={DETAILS_PANE} direction={-1} onResize={resizeDetails} />
            <aside aria-label="Frame details" className="shrink-0 overflow-y-auto overscroll-contain" style={{ width: detailsWidth }}>
                <div className="flex flex-col gap-4 p-3 text-xs">
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5">
                    <dt className="text-muted-foreground">ID</dt>
                    <dd className="truncate font-mono text-foreground">{selected.id}</dd>
                    <dt className="text-muted-foreground">Type</dt>
                    <dd className="capitalize text-foreground">{type}</dd>
                    <dt className="text-muted-foreground">Resolution</dt>
                    <dd className="font-mono text-foreground">
                      {selected.resolutionWidth} × {selected.resolutionHeight}
                    </dd>
                    <dt className="text-muted-foreground">Screen</dt>
                    <dd className="font-mono text-foreground">
                      {selected.screenWidthMm && selected.screenHeightMm
                        ? `${selected.screenWidthMm} × ${selected.screenHeightMm} mm`
                        : 'Not measured'}
                    </dd>
                    <dt className="text-muted-foreground">Layout</dt>
                    <dd className="truncate text-foreground">{selected.layoutName ?? 'None'}</dd>
                    {selected.wall && (
                      <>
                        <dt className="text-muted-foreground">Wall</dt>
                        <dd className="text-foreground">{wallTag(selected)}</dd>
                      </>
                    )}
                  </dl>

                  <div className="flex flex-col gap-2">
                    <p className="text-muted-foreground">Display URL</p>
                    <code className="break-all rounded-md border border-border bg-background/60 px-2.5 py-2 font-mono text-[11px] text-foreground">
                      {`/frame/${encodeURIComponent(selected.id)}`}
                    </code>
                    <p className="text-[11px] text-muted-foreground">
                      {selected.hosted
                        ? 'Opening or copying requests a fresh authorized setup link.'
                        : 'Open the display on this device or copy the URL.'}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <a
                        href={displayLinkEndpoint(selected.id, { redirect: true })}
                        target="_blank"
                        rel="noreferrer"
                        className={buttonVariants({ variant: 'outline', size: 'sm', className: 'min-h-10 gap-1.5 text-xs' })}
                      >
                        <ExternalLink className="size-3.5" aria-hidden />
                        Open display
                      </a>
                      {typeof window !== 'undefined' && <CopyButton key={selected.id} frameId={selected.id} />}
                    </div>
                  </div>

                  <div className="flex flex-col gap-2 border-t border-border pt-3">
                    {selected.wall && onOpenArranger && (
                      <Button
                        type="button"
                        variant="outline"
                        className="min-h-10 text-xs"
                        onClick={() => onOpenArranger(selected.id)}
                      >
                        <MonitorPlay className="mr-1.5 size-3.5" aria-hidden />
                        Open wall arranger
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-10 text-xs"
                      onClick={() => openAdministration(selected.id)}
                    >
                      <Settings2 className="mr-1.5 size-3.5" aria-hidden />
                      Frame administration
                    </Button>
                  </div>
                </div>
            </aside>
          </>
        )}
      </div>

      {adminDialog}
    </div>
  )
}
