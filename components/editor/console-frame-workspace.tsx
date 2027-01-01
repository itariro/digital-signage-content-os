'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import useSWR, { mutate as mutateCache } from 'swr'
import {
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  GalleryVerticalEnd,
  LayoutTemplate,
  MonitorPlay,
  RefreshCw,
  Search,
  Settings2,
  SlidersHorizontal,
  CalendarClock,
} from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { fetchFrames, type Frame } from './frame-switcher'
import { FrameCard, type FrameCardSize } from './frame-card'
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

type Filter = 'all' | 'physical' | 'virtual' | 'walls'
type WorkspaceTab = 'layout' | 'albums' | 'schedule' | 'details'
const SCROLL_KEY = 'mural.console-workspace.scroll'

const TABS: { id: WorkspaceTab; label: string; icon: typeof LayoutTemplate }[] = [
  { id: 'layout', label: 'Layout', icon: LayoutTemplate },
  { id: 'albums', label: 'Albums', icon: GalleryVerticalEnd },
  { id: 'schedule', label: 'Schedule', icon: CalendarClock },
  { id: 'details', label: 'Details', icon: SlidersHorizontal },
]

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'physical', label: 'Physical' },
  { value: 'virtual', label: 'Virtual' },
  { value: 'walls', label: 'Walls' },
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

function saveScroll(value: number) {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.setItem(SCROLL_KEY, String(value))
  } catch {
    // Storage can be unavailable in privacy modes; scroll restoration is best effort.
  }
}

function readScroll(): number {
  if (typeof window === 'undefined') return 0
  try {
    const raw = window.sessionStorage.getItem(SCROLL_KEY)
    const parsed = raw === null ? 0 : Number(raw)
    return Number.isFinite(parsed) ? parsed : 0
  } catch {
    return 0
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
  const [size, setSize] = useState<FrameCardSize>('M')
  const [filter, setFilter] = useState<Filter>('all')
  const [tab, setTab] = useState<WorkspaceTab>('layout')
  const [adminOpen, setAdminOpen] = useState(initialPanel === 'frames')
  const [adminSelectedId, setAdminSelectedId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const scrollRef = useRef<HTMLDivElement>(null)
  const restoredRef = useRef(false)

  const selected = frames.find((frame) => frame.id === selectedId) ?? null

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

  const groups = useMemo(() => {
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
    const ordered = Array.from(walls.values())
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
    const element = scrollRef.current
    if (!element) return
    element.scrollTop = readScroll()
  }, [isLoading, data])

  useEffect(() => {
    return () => {
      if (scrollRef.current) saveScroll(scrollRef.current.scrollTop)
    }
  }, [])

  const scheduleStoreKey =
    selected && tab === 'schedule' ? `/api/store?frame=${encodeURIComponent(selected.id)}` : null
  const {
    data: selectedStore,
    error: storeError,
  } = useSWR<FrameStore>(scheduleStoreKey, fetchStore, { revalidateOnFocus: false })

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
      await mutate()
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

  return (
    <div className="flex h-full min-h-0 bg-background text-foreground">
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold">Frame workspace</h2>
            <p className="text-xs text-muted-foreground">
              {frames.length} frames · {visibleFrames.length} shown
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {adminButton}
            <div className="flex items-center gap-1" role="group" aria-label="Card size">
              {(['S', 'M', 'L'] as const).map((value) => (
                <Button
                  key={value}
                  type="button"
                  size="sm"
                  variant={size === value ? 'default' : 'outline'}
                  aria-pressed={size === value}
                  className="min-h-8"
                  onClick={() => setSize(value)}
                >
                  {value}
                </Button>
              ))}
            </div>
          </div>
        </header>

        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5">
          <div className="relative min-w-44 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" aria-hidden />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search frames…"
              aria-label="Search frames"
              className="pl-8"
            />
          </div>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Filter frames">
            {FILTERS.map((item) => (
              <Button
                key={item.value}
                type="button"
                size="sm"
                variant={filter === item.value ? 'default' : 'outline'}
                aria-pressed={filter === item.value}
                className="min-h-8"
                onClick={() => setFilter(item.value)}
              >
                {item.label}
              </Button>
            ))}
          </div>
        </div>

        {message && (
          <div className="px-4 pt-3">
            <Alert variant="destructive" className="border-destructive/40 bg-destructive/10">
              <AlertDescription className="text-xs">{message}</AlertDescription>
            </Alert>
          </div>
        )}

        <div
          ref={scrollRef}
          onScroll={(event) => saveScroll(event.currentTarget.scrollTop)}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4"
        >
          {groups.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">No frames match those filters.</p>
          ) : (
            <div className="flex flex-col gap-5">
              {groups.map((group) => (
                <section key={group.key} aria-label={group.title}>
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{group.title}</h3>
                    {group.state && (
                      <StatusBadge tone={group.state === 'live' ? 'success' : group.state === 'scheduled' ? 'warning' : 'neutral'} dot>
                        {group.state === 'live' ? 'Live' : group.state === 'scheduled' ? 'Scheduled' : 'Draft'}
                      </StatusBadge>
                    )}
                    {group.key.startsWith('wall:') && onOpenArranger && (
                      <button
                        type="button"
                        onClick={() => onOpenArranger(group.frames[0]?.id)}
                        className="text-[11px] font-medium text-primary underline-offset-4 hover:underline"
                      >
                        Open arranger
                      </button>
                    )}
                  </div>
                  <div
                    className={cn(
                      'grid gap-3',
                      size === 'S'
                        ? 'grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 2xl:grid-cols-6'
                        : size === 'L'
                          ? 'grid-cols-1 xl:grid-cols-2'
                          : 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-3',
                    )}
                  >
                    {group.frames.map((frame) => (
                      <FrameCard
                        key={frame.id}
                        frame={frame}
                        size={size}
                        selected={selectedId === frame.id}
                        onSelect={(id) => {
                          setSelectedId(id)
                          setMessage('')
                        }}
                        onOpenEditor={(id) => editFrame(id)}
                        onViewDetails={(id) => {
                          setSelectedId(id)
                          setTab('details')
                        }}
                        showDetailsButton
                      />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      </div>

      <aside
        aria-label="Selected frame"
        className="flex w-80 shrink-0 flex-col border-l border-border bg-card/30 xl:w-96"
      >
        {!selected ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
            <MonitorPlay className="size-5 text-muted-foreground" aria-hidden />
            <p className="text-sm font-medium text-foreground">Select a frame</p>
            <p className="text-xs text-muted-foreground">
              Pick a frame card to edit its layout, albums, schedule, or details.
            </p>
          </div>
        ) : (
          <>
            <header className="border-b border-border px-3 py-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-semibold text-foreground">{selected.name}</h2>
                  <p className="truncate font-mono text-[11px] text-muted-foreground">{selected.id}</p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-8 shrink-0 gap-1 text-xs"
                  onClick={() => editFrame(selected.id)}
                >
                  <ArrowLeft className="size-3.5 rotate-180" aria-hidden />
                  Open editor
                </Button>
              </div>
              <div className="mt-2 flex flex-wrap gap-1">
                <Badge variant="secondary" className="text-[10px]">
                  {frameType(selected) === 'physical'
                    ? 'Physical'
                    : frameType(selected) === 'local'
                      ? 'Local'
                      : frameType(selected) === 'pending'
                        ? 'Pending'
                        : 'Virtual'}
                </Badge>
                {selected.wall && (
                  <Badge variant="outline" className="text-[10px]">
                    {wallTag(selected)}
                  </Badge>
                )}
              </div>
            </header>

            <div role="tablist" aria-label="Selected frame sections" className="flex shrink-0 items-stretch border-b border-border px-2">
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
                    onClick={() => setTab(item.id)}
                    className={cn(
                      'flex min-h-10 flex-1 items-center justify-center gap-1.5 border-b-2 px-1 text-[11px] font-medium transition-colors',
                      active
                        ? 'border-primary text-foreground'
                        : 'border-transparent text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <Icon className="size-3.5" aria-hidden />
                    {item.label}
                  </button>
                )
              })}
            </div>

            <div
              id={`workspace-tab-${tab}`}
              role="tabpanel"
              aria-labelledby={`workspace-tab-trigger-${tab}`}
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
            >
              {tab === 'layout' && (
                <div className="flex flex-col gap-3 p-3">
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
              )}

              {tab === 'albums' && (
                <div className="flex flex-col gap-3 p-3">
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
                <div className="min-h-full">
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

              {tab === 'details' && (
                <div className="flex flex-col gap-4 p-3 text-xs">
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5">
                    <dt className="text-muted-foreground">ID</dt>
                    <dd className="truncate font-mono text-foreground">{selected.id}</dd>
                    <dt className="text-muted-foreground">Type</dt>
                    <dd className="text-foreground">{frameType(selected)}</dd>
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
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-10 text-xs"
                      onClick={() => editFrame(selected.id)}
                    >
                      <ArrowLeft className="mr-1.5 size-3.5 rotate-180" aria-hidden />
                      Open editor
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </aside>

      {adminDialog}
    </div>
  )
}
