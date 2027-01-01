'use client'

import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import useSWR, { mutate as mutateCache } from 'swr'
import { Bell, CalendarClock, Frame, GalleryVerticalEnd, Grid2X2, Layers, LayoutTemplate, MonitorPlay, SlidersHorizontal, Sparkles, Type } from 'lucide-react'
import { toast, Toaster } from 'sonner'
import type { Album, AlbumTheme, DisplayDecision, Experiences, FrameSchedule, FrameStore, Layout, Widget } from '@/lib/types'
import { THEME_META } from '@/lib/albums'
import { activeSlide } from '@/components/frame/frame-scene'
import { formatLocalInputValue, resolveOptionalTimezone } from '@/lib/zoned-time'
import { clockParts, resolveDisplay } from '@/lib/schedule'
import { liveCanvasOutput, summarizeFrameOutput } from '@/lib/frame-output'
import { resolveCanvasPreRoll, resolvePendingCanvasDeployment } from '@/lib/canvas/takeover'
import { useCanvasOutput } from '@/hooks/use-canvas-output'
import { CanvasOutputPreview } from '@/components/frame/canvas/canvas-output-preview'
import { FrameOutputStatus } from './frame-output-status'
import { fetchFrames, type Frame as DirectoryFrame } from './frame-switcher'
import { AlbumsPanel } from './albums-panel'
import { ExperiencesPanel } from './experiences-panel'
import { SchedulePanel } from './schedule-panel'
import { ConsoleFrameWorkspace, type ConsoleWorkspacePanel } from './console-frame-workspace'
import { ConsoleSidebar, type ConsoleSidebarItem } from './console-sidebar'
import { FRAME_HEIGHT, FRAME_WIDTH } from '@/lib/types'
import { googleFontHref } from '@/lib/fonts'
import { BUILTIN_COMBOS, createWidget, getDefinition, instantiateGroup, normalizeGroup } from '@/lib/widgets'
import { BUILTIN_STICKERS, createStickerWidget } from '@/lib/text-stickers'
import { useEditor } from '@/hooks/use-editor'
import { useEditorTheme } from '@/hooks/use-editor-theme'
import { useFrameStore, useWeather } from '@/hooks/use-frame-store'
import { useNow } from '@/hooks/use-now'
import { Canvas, type DropPayload, type Overlay } from './canvas'
import { Inspector } from './inspector'
import { LayersPanel } from './layers-panel'
import { LayoutsPanel } from './layouts-panel'
import { FontsPanel } from './fonts-panel'
import { NotificationsPanel } from './notifications-panel'
import { NotificationProvider } from '@/components/notifications/notification-provider'
import { TopBar } from './top-bar'
import { PreviewOverlay } from './preview-overlay'
import { LiveDataContext } from './widget-preview'
import { LibraryPanel } from './library-panel'
import { FrameAdminPanel } from './frame-admin-panel'
import { CanvasAdminPanel } from './canvas-admin/canvas-admin-panel'
import { EditorDrawer, type EditorDrawerConfig } from './editor-drawer'
import { consoleViewHref, type ConsoleView } from '@/lib/console/view'
import { useAlertConfirmation } from '@/components/ui/use-alert-confirmation'

const PANELS = [
  { id: 'layers', label: 'Layers', icon: Layers },
  { id: 'layouts', label: 'Layouts', icon: LayoutTemplate },
  { id: 'albums', label: 'Albums', icon: GalleryVerticalEnd },
  { id: 'fonts', label: 'Fonts', icon: Type },
  { id: 'schedule', label: 'Schedule', icon: CalendarClock },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'experiences', label: 'Bob', icon: Sparkles },
] as const

type PanelId = 'widgets' | 'frames' | (typeof PANELS)[number]['id']
type DrawerId = PanelId | 'canvas' | 'properties'

const DRAWER_CONFIGS: Record<DrawerId, EditorDrawerConfig> = {
  widgets: { size: 'custom', width: 288, minWidth: 240, maxWidth: 420, resizable: true },
  frames: { size: 'full', minWidth: 720, maxWidth: '100%', resizable: true },
  canvas: { size: 'extra-large', minWidth: 480, maxWidth: '100%', resizable: true },
  layers: { size: 'compact', minWidth: 320, resizable: true },
  layouts: { size: 'medium', minWidth: 360, resizable: true },
  albums: { size: 'medium', minWidth: 360, resizable: true },
  fonts: { size: 'compact', minWidth: 320, resizable: true },
  schedule: { size: 'extra-large', minWidth: 720, maxWidth: '100%', resizable: true },
  notifications: { size: 'compact', minWidth: 320, resizable: true },
  experiences: { size: 'medium', minWidth: 360, resizable: true },
  properties: { size: 'custom', width: 504, minWidth: 360, maxWidth: '100%', resizable: true },
}

function errorMessage(e: unknown) {
  return e instanceof Error ? e.message : 'Something went wrong'
}

function isTyping(target: EventTarget | null) {
  const el = target as HTMLElement | null
  if (!el) return false
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable
}

export function Editor({
  initialStore,
  frameId,
  singleFrame = false,
  canManageFrames = false,
  clerkEnabled = false,
  initialPanel = null,
  initialSection = null,
  onNavigate,
  onDirtyChange,
}: {
  initialStore: FrameStore
  frameId?: string
  singleFrame?: boolean
  canManageFrames?: boolean
  clerkEnabled?: boolean
  initialPanel?: 'frames' | null
  initialSection?: 'layouts' | 'albums' | 'schedule' | 'experiences' | 'canvas' | null
  onNavigate?: (view: ConsoleView) => void
  onDirtyChange?: (dirty: boolean, version: number) => void
}) {
  const { store, call } = useFrameStore(initialStore, frameId, singleFrame ? { refreshInterval: 3_000 } : undefined)
  const editor = useEditor(initialStore.layouts.find((l) => l.id === initialStore.activeId) ?? initialStore.layouts[0])
  const theme = useEditorTheme()
  const { requestConfirmation, confirmationDialog } = useAlertConfirmation()
  const { state, dirty } = editor
  const now = useNow()
  useEffect(() => onDirtyChange?.(dirty, editor.revision), [dirty, editor.revision, onDirtyChange])
  const viewFrameId = frameId ?? 'home'
  const localCanvas = useCanvasOutput(viewFrameId, singleFrame)
  const { data: directoryFrames, mutate: refreshDirectory } = useSWR<DirectoryFrame[]>(
    '/api/frames',
    fetchFrames,
    {
      refreshInterval: singleFrame ? 10_000 : 30_000,
      revalidateOnFocus: singleFrame,
    },
  )
  const localDirectoryFrame = singleFrame
    ? directoryFrames?.find((entry) => entry.id === 'home') ?? directoryFrames?.[0] ?? null
    : directoryFrames?.find((entry) => entry.id === viewFrameId) ?? null
  const localEnrollment = localDirectoryFrame?.enrollment ?? null
  const localOutput = localDirectoryFrame?.output ?? null
  const [showLocalEditor, setShowLocalEditor] = useState(false)
  const frameTimeZone = resolveOptionalTimezone(
    store.schedule?.timezone || store.experiences?.settings?.timezone,
    localCanvas.snapshot?.timezone,
  )
  const resolvedDisplay = resolveDisplay(store, clockParts(now ?? new Date(), frameTimeZone))
  const canvasNight = localCanvas.model?.takeover?.deployment.config.nightMode === 'inherit'
    ? (resolvedDisplay.night ? store.schedule.night : null)
    : null
  const syncedNowMs = localCanvas.syncedNow()
  // The canvas poll can see a deployment or Identify before the directory
  // does; prefer what the render model says is live right now.
  const canvasOutput = localOutput ? liveCanvasOutput(localOutput, localCanvas.model, syncedNowMs) : null
  const localNowMs = now?.getTime() ?? Date.now()
  const canvasSnapshotKnown = singleFrame && localCanvas.snapshot !== null
  const snapshotState = localCanvas.snapshot?.state ?? null
  const futureScheduled = localOutput?.mode === 'scheduled' && Boolean(
    resolveCanvasPreRoll(snapshotState, syncedNowMs) ||
    resolvePendingCanvasDeployment(snapshotState, syncedNowMs),
  )
  // The directory polls slower than the canvas snapshot, so a mode the render
  // model no longer confirms is stale. Fall back to the local layout summary
  // and refresh the directory instead of keeping an old canvas status on screen.
  const staleDirectoryMode = Boolean(
    canvasSnapshotKnown &&
    localOutput &&
    localOutput.mode !== 'local' &&
    (
      (localCanvas.model === null && !futureScheduled) ||
      ((localOutput.mode === 'canvas' || localOutput.mode === 'identify') && canvasOutput === null)
    ),
  )
  const directoryOutput = staleDirectoryMode && localOutput
    ? summarizeFrameOutput(store, null, syncedNowMs, localNowMs,
      localOutput.layoutId ? { localLayoutId: localOutput.layoutId } : undefined)
    : localOutput
  const effectiveOutput = canvasOutput ?? directoryOutput
  const takeoverEffectiveAt = localCanvas.model?.takeover?.deployment.effectiveAt
  // The directory is polled, so it can still say scheduled after the screen has switched.
  const scheduledDue = localOutput?.mode === 'scheduled' &&
    takeoverEffectiveAt !== undefined &&
    syncedNowMs >= takeoverEffectiveAt
  const directoryDrift = Boolean(
    (canvasOutput && localOutput && localOutput.mode !== canvasOutput.mode) ||
    (staleDirectoryMode && localOutput && localOutput.mode !== 'local'),
  )
  // Requiring directory output keeps the status strip, and its way back to the editor, on screen.
  const liveOutputActive = Boolean(
    singleFrame &&
    localCanvas.model &&
    localOutput &&
    (canvasOutput !== null || scheduledDue),
  )
  const weather = useWeather(state.settings)
  const [activeDrawer, setActiveDrawer] = useState<DrawerId | null>(() =>
    canManageFrames && initialPanel === 'frames' ? 'frames' : null,
  )
  const [frameAdminSelectedId, setFrameAdminSelectedId] = useState<string | null>(null)
  const [frameAdminInitialView, setFrameAdminInitialView] = useState<'dashboard' | 'frames'>(
    () => (initialPanel === 'frames' ? 'frames' : 'dashboard'),
  )
  const initialSectionApplied = useRef(false)
  useEffect(() => {
    if (initialSectionApplied.current || !initialSection) return
    initialSectionApplied.current = true
    if (singleFrame) return
    if (initialSection === 'canvas' && !canManageFrames) return
    setActiveDrawer(initialSection)
  }, [initialSection, singleFrame, canManageFrames])
  const drawerTriggers = useRef(new Map<DrawerId, HTMLButtonElement>())
  const [previewOpen, setPreviewOpen] = useState(false)
  const [previewDecision, setPreviewDecision] = useState<DisplayDecision | null>(null)
  const [saving, setSaving] = useState(false)
  const [nightPreview, setNightPreview] = useState(false)
  const [overlay, setOverlay] = useState<Overlay>('none')
  const [openAlbumId, setOpenAlbumId] = useState<string | null>(null)
  const [albumDraft, setAlbumDraft] = useState<Album | null>(null)
  const albumDraftRef = useRef<Album | null>(null)
  const albumQueue = useRef<Promise<unknown>>(Promise.resolve())
  const clipboard = useRef<Widget[]>([])

  function closeDrawer() {
    if (!activeDrawer) return
    const trigger = drawerTriggers.current.get(activeDrawer)
    setActiveDrawer(null)
    requestAnimationFrame(() => trigger?.focus())
  }

  function showDrawer(id: DrawerId) {
    if (activeDrawer === null) {
      const trigger = document.activeElement
      if (trigger instanceof HTMLButtonElement) drawerTriggers.current.set(id, trigger)
    }
    setActiveDrawer(id)
  }

  function toggleDrawer(id: DrawerId, trigger: HTMLButtonElement) {
    if (activeDrawer === id) {
      closeDrawer()
      return
    }
    drawerTriggers.current.set(id, trigger)
    setActiveDrawer(id)
  }

  function openFrameAdministration(frameId?: string | null, initialView: 'dashboard' | 'frames' = 'dashboard') {
    setFrameAdminSelectedId(frameId ?? null)
    setFrameAdminInitialView(initialView)
    showDrawer('frames')
  }

  const liveAlbums = useMemo(
    () => store.albums.map((a) => (albumDraft?.id === a.id ? albumDraft : a)),
    [store.albums, albumDraft],
  )
  const layoutAlbum = liveAlbums.find((a) => a.id === state.settings.albumId) ?? null

  function updateAlbum(id: string, fn: (album: Album) => Album, persist = true) {
    const base = albumDraftRef.current?.id === id ? albumDraftRef.current : store.albums.find((a) => a.id === id)
    if (!base) return
    const next = fn(base)
    albumDraftRef.current = next
    setAlbumDraft(next)
    if (!persist) return
    const { name, theme, items, slideshow, mapArt } = next
    albumQueue.current = albumQueue.current
      .then(() => call(`/api/albums/${id}`, 'PUT', { name, theme, items, slideshow, mapArt }))
      .catch((e) => toast.error(errorMessage(e)))
  }

  async function createAlbum(theme: AlbumTheme) {
    try {
      const { id } = await call('/api/albums', 'POST', { name: THEME_META[theme].label, theme })
      if (id) setOpenAlbumId(id)
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  function deleteAlbum(album: Album) {
    requestConfirmation({
      title: `Delete "${album.name}"?`,
      description: 'Layouts using this album will fall back to the photo library.',
      confirmLabel: 'Delete album',
      destructive: true,
      onConfirm: async () => {
        try {
          await albumQueue.current
          await call(`/api/albums/${album.id}`, 'DELETE')
          setOpenAlbumId(null)
          if (state.settings.albumId === album.id) editor.updateSettings({ albumId: null })
          toast.success('Album deleted')
        } catch (e) {
          toast.error(errorMessage(e))
        }
      },
    })
  }

  function attachAlbum(id: string | null) {
    editor.updateSettings({ albumId: id })
    if (id) toast.success('Album added to this layout', { description: 'Save the layout to publish it to the frame.' })
  }

  async function saveSchedule(schedule: FrameSchedule) {
    // Let the schedule panel surface failures and roll back its draft. It
    // treats a resolved promise as a confirmed save.
    await call('/api/schedule', 'PUT', schedule)
    await refreshDirectory().catch(() => {})
  }

  async function saveExperiences(experiences: Experiences) {
    try {
      await call('/api/experiences', 'PUT', experiences)
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  const selectedWidgets = state.widgets.filter((w) => state.selected.includes(w.id))

  const liveLayouts = useMemo(
    () =>
      store.layouts.map((l) =>
        l.id === state.layoutId ? { ...l, name: state.name, widgets: state.widgets, settings: state.settings } : l,
      ),
    [store.layouts, state.layoutId, state.name, state.widgets, state.settings],
  )

  function payloadFor() {
    return { name: state.name.trim() || 'Untitled layout', widgets: state.widgets, settings: state.settings }
  }

  async function save() {
    if (saving) return
    setSaving(true)
    try {
      await call(`/api/layouts/${state.layoutId}`, 'PUT', payloadFor())
      editor.markSaved()
      toast.success('Layout saved')
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  function requestDiscard(onConfirm: () => void | Promise<void>) {
    requestConfirmation({
      title: 'Discard unsaved changes?',
      description: 'Your current layout has unsaved changes. Discard them to continue.',
      confirmLabel: 'Discard changes',
      onConfirm,
    })
  }

  function selectFrame(id: string) {
    if (id === viewFrameId) return false
    if (onNavigate) {
      onNavigate({ frameId: id })
      return true
    }
    const href = consoleViewHref({ frameId: id })
    if (dirty) {
      requestDiscard(() => window.location.assign(href))
      return false
    }
    window.location.assign(href)
    return true
  }

  function openLayout(id: string, source = store.layouts) {
    const layout = source.find((l) => l.id === id)
    if (layout) editor.load(layout)
  }

  function createLayout(input: { name: string; widgets: Widget[]; settings: Layout['settings'] }, message: string) {
    if (dirty) {
      requestDiscard(() => performCreateLayout(input, message))
      return
    }
    void performCreateLayout(input, message)
  }

  async function performCreateLayout(input: { name: string; widgets: Widget[]; settings: Layout['settings'] }, message: string) {
    try {
      const { store: next, id } = await call('/api/layouts', 'POST', input)
      await mutateCache('/api/frames')
      if (id) openLayout(id, next.layouts)
      showDrawer('layouts')
      toast.success(message)
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  function deleteLayout(layout: Layout) {
    requestConfirmation({
      title: `Delete "${layout.name}"?`,
      description: 'This action cannot be undone.',
      confirmLabel: 'Delete layout',
      destructive: true,
      onConfirm: async () => {
        try {
          const { store: next } = await call(`/api/layouts/${layout.id}`, 'DELETE')
          await mutateCache('/api/frames')
          if (layout.id === state.layoutId && next.layouts[0]) editor.load(next.layouts[0])
          toast.success('Layout deleted')
        } catch (e) {
          toast.error(errorMessage(e))
        }
      },
    })
  }

  async function activate(id: string) {
    try {
      await call('/api/active', 'PUT', { id })
      const name = liveLayouts.find((l) => l.id === id)?.name
      toast.success(`${name} is now showing on the frame`, {
        description: id === state.layoutId && dirty ? 'Save to push your latest edits to the frame.' : undefined,
      })
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  async function importLayout(file: File) {
    try {
      const json = JSON.parse(await file.text())
      await createLayout(
        { name: String(json.name ?? file.name.replace(/\.json$/, '')), widgets: json.widgets, settings: json.settings },
        'Layout imported',
      )
    } catch {
      toast.error('That file is not a valid layout export')
    }
  }

  function exportLayout() {
    const blob = new Blob([JSON.stringify({ version: 1, ...payloadFor() }, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${(state.name || 'layout').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  async function savePreset(widgets: Widget[]) {
    const fallback = widgets.length === 1 ? getDefinition(widgets[0].type).label : 'Widget group'
    const name = window.prompt('Name this widget', `My ${fallback.toLowerCase()}`)
    if (!name?.trim()) return
    try {
      await call('/api/presets', 'POST', { name: name.trim(), widgets: normalizeGroup(widgets) })
      showDrawer('layers')
      toast.success(`Saved "${name.trim()}" to My widgets`)
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  async function deletePreset(id: string) {
    try {
      await call('/api/presets', 'DELETE', { id })
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  async function addFont(family: string) {
    try {
      await call('/api/fonts', 'POST', { family })
      toast.success(`${family} added to your typefaces`)
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  async function removeFont(family: string) {
    try {
      await call('/api/fonts', 'DELETE', { family })
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  function addItem(payload: DropPayload, point = { x: FRAME_WIDTH / 2, y: FRAME_HEIGHT / 2 }) {
    const clamp = { x: Math.min(FRAME_WIDTH, Math.max(0, point.x)), y: Math.min(FRAME_HEIGHT, Math.max(0, point.y)) }
    if (payload.kind === 'widget') {
      editor.addWidgets([createWidget(payload.type, clamp)])
      return
    }
    if (payload.kind === 'sticker') {
      const template = BUILTIN_STICKERS.find((s) => s.id === payload.id)
      if (template) editor.addWidgets([createStickerWidget(template, clamp)])
      return
    }
    const source =
      payload.kind === 'combo'
        ? BUILTIN_COMBOS.find((c) => c.id === payload.id)?.build()
        : store.presets.find((p) => p.id === payload.id)?.widgets
    if (source?.length) editor.addWidgets(instantiateGroup(source, clamp))
  }

  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented) return
    const target = e.target
    const insidePreview = target instanceof Element && Boolean(target.closest('[data-preview-overlay]'))
    if (e.key === 'Escape' && previewOpen && insidePreview) {
      e.preventDefault()
      setPreviewOpen(false)
      return
    }
    if (target instanceof Element && target.closest('[role="alertdialog"], [role="dialog"][aria-modal="true"], [role="menu"]')) {
      return
    }
    const mod = e.metaKey || e.ctrlKey
    if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault()
      if (dirty) save()
      return
    }
    if (e.key === 'Escape') {
      if (previewOpen) setPreviewOpen(false)
      else editor.select([])
      return
    }
    if (previewOpen || isTyping(e.target)) return
    if (liveOutputActive && !showLocalEditor) return
    const ids = state.selected
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      if (e.shiftKey) editor.redo()
      else editor.undo()
    } else if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault()
      editor.redo()
    } else if (mod && e.key.toLowerCase() === 'a') {
      e.preventDefault()
      editor.select(state.widgets.map((w) => w.id))
    } else if (mod && e.key.toLowerCase() === 'c' && ids.length) {
      clipboard.current = structuredClone(selectedWidgets)
      toast(`Copied ${ids.length} widget${ids.length === 1 ? '' : 's'}`, { description: 'Paste into any layout with ⌘V' })
    } else if (mod && e.key.toLowerCase() === 'x' && ids.length) {
      clipboard.current = structuredClone(selectedWidgets)
      editor.removeWidgets(ids)
    } else if (mod && e.key.toLowerCase() === 'v' && clipboard.current.length) {
      e.preventDefault()
      editor.duplicateWidgets(clipboard.current)
      clipboard.current = clipboard.current.map((w) => ({ ...w, x: w.x + 40, y: w.y + 40 }))
    } else if (mod && e.key.toLowerCase() === 'd' && ids.length) {
      e.preventDefault()
      editor.duplicateWidgets(selectedWidgets)
    } else if (mod && e.key.toLowerCase() === 'g' && ids.length > 1) {
      e.preventDefault()
      if (e.shiftKey) editor.ungroup(ids)
      else editor.group(ids)
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && ids.length) {
      e.preventDefault()
      editor.removeWidgets(ids)
    } else if (e.key.startsWith('Arrow') && ids.length) {
      e.preventDefault()
      const step = e.shiftKey ? 10 : 1
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
      const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
      editor.updateWidgets(
        selectedWidgets.filter((w) => !w.locked).map((w) => w.id),
        (w) => ({ ...w, x: w.x + dx, y: w.y + dy }),
      )
    }
  })

  const dismissDrawerOnEscape = useEffectEvent((e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return
    const target = e.target
    if (target instanceof Element && target.closest('[role="alertdialog"], [role="dialog"][aria-modal="true"], [role="menu"]')) {
      return
    }
    e.preventDefault()
    e.stopPropagation()
    closeDrawer()
  })

  useEffect(() => {
    const handler = (e: KeyboardEvent) => onKeyDown(e)
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  useEffect(() => {
    if (!activeDrawer) return
    const handler = (e: KeyboardEvent) => dismissDrawerOnEscape(e)
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [activeDrawer])

  useEffect(() => {
    if (!dirty) return
    const handler = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [dirty])

  useEffect(() => {
    if (scheduledDue || directoryDrift) void refreshDirectory()
  }, [scheduledDue, directoryDrift, refreshDirectory])

  useEffect(() => {
    if (!liveOutputActive) setShowLocalEditor(false)
  }, [liveOutputActive])

  useEffect(() => {
    if (!previewOpen) return
    if (liveOutputActive) {
      setPreviewDecision(null)
      return
    }
    setPreviewDecision(null)
    let cancelled = false
    ;(async () => {
      try {
        // Ask the frame for ITS wall time: the preview endpoint interprets
        // dateTime as frame-local, so the browser's clock would simulate the
        // wrong instant whenever the editor's zone differs from the frame's.
        const nowRes = await fetch('/api/display/preview?frame=home')
        if (!nowRes.ok) return
        const { frameLocalNow } = (await nowRes.json()) as { frameLocalNow?: string }
        const res = await fetch('/api/display/preview?frame=home', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          // notification mode is what live frames publish (Bob speech); the
          // overlay should reflect that winner, not the layout-mode one.
          body: JSON.stringify({ dateTime: frameLocalNow ?? formatLocalInputValue(new Date()), selection: 'notification' }),
        })
        if (!res.ok) return
        const data = (await res.json()) as { decision?: DisplayDecision }
        if (!cancelled) setPreviewDecision(data.decision ?? null)
      } catch {
        if (!cancelled) setPreviewDecision(null)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [previewOpen, liveOutputActive])

  const liveData = useMemo(
    () => ({ now, weather, settings: state.settings, slide: activeSlide(layoutAlbum, now) }),
    [now, weather, state.settings, layoutAlbum],
  )
  const showWorkspace = !singleFrame && !frameId && canManageFrames
  const openConsoleFrame = (id: string, panel?: ConsoleWorkspacePanel | 'canvas') => {
    onNavigate?.({ frameId: id, panel })
  }
  const workspaceSidebarItems: ConsoleSidebarItem[] = [
    { id: 'workspace', label: 'Workspace', icon: GalleryVerticalEnd, active: true, current: true },
    ...(canManageFrames ? [
      { id: 'canvas', label: 'Canvas', icon: MonitorPlay, active: activeDrawer === 'canvas' },
      { id: 'frames', label: 'Frame administration', icon: Frame, active: activeDrawer === 'frames' },
    ] : []),
  ]
  const editorSidebarItems: ConsoleSidebarItem[] = [
    { id: 'widgets', label: 'Widgets', icon: Grid2X2, active: activeDrawer === 'widgets' },
    ...((canManageFrames || singleFrame) ? [
      { id: 'frames', label: singleFrame ? 'This frame' : 'Frame administration', icon: Frame, active: activeDrawer === 'frames' },
    ] : []),
    ...(canManageFrames && !singleFrame ? [
      { id: 'canvas', label: 'Canvas', icon: MonitorPlay, active: activeDrawer === 'canvas' },
    ] : []),
    ...PANELS.map((panel) => ({
      id: panel.id,
      label: panel.id === 'experiences' ? 'Experiences' : panel.label,
      icon: panel.icon,
      active: activeDrawer === panel.id,
    })),
    { id: 'properties', label: 'Properties', icon: SlidersHorizontal, active: activeDrawer === 'properties', className: 'lg:hidden' },
  ]
  const sidebarItems = showWorkspace ? workspaceSidebarItems : editorSidebarItems

  function selectSidebarItem(id: string, trigger: HTMLButtonElement) {
    if (id === 'workspace') return
    if (id === 'frames') {
      setFrameAdminSelectedId(null)
      setFrameAdminInitialView('dashboard')
    }
    toggleDrawer(id as DrawerId, trigger)
  }

  const drawerTitle =
    activeDrawer === 'widgets'
      ? 'Widgets'
      : activeDrawer === 'frames'
        ? singleFrame ? 'This frame' : 'Frame administration'
        : activeDrawer === 'canvas' ? 'Canvas'
          : activeDrawer === 'properties' ? 'Properties'
            : PANELS.find((panel) => panel.id === activeDrawer)?.label ?? 'Editor panel'

  return (
    <LiveDataContext value={liveData}>
      <NotificationProvider notifications={store.notifications}>
      {confirmationDialog}
      {store.customFonts.map((family) => (
        <link key={family} rel="stylesheet" href={googleFontHref(family)} precedence="default" />
      ))}
      <div className="flex h-dvh min-h-0 flex-col overflow-hidden bg-background">
        <TopBar
          singleFrame={singleFrame}
          clerkEnabled={clerkEnabled}
          localNowMs={now?.getTime() ?? Date.now()}
          canvasNowMs={singleFrame ? localCanvas.syncedNow() : undefined}
          dirty={dirty}
          saving={saving}
          onSave={save}
          onPreview={() => setPreviewOpen(true)}
          currentFrameId={viewFrameId}
          onSelectFrame={selectFrame}
          workspaceMode={showWorkspace}
          onBackToWorkspace={
            !singleFrame && frameId
              ? onNavigate
                ? () => onNavigate({})
                : () => window.location.assign(consoleViewHref({}))
              : undefined
          }
        />
        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          <ConsoleSidebar view={showWorkspace ? 'workspace' : 'editor'} items={sidebarItems} onSelect={selectSidebarItem} />
          {showWorkspace ? (
            <main className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
              <ConsoleFrameWorkspace
                onEditFrame={(id, panel) => openConsoleFrame(id, panel)}
                onOpenArranger={(id) => id && openConsoleFrame(id, 'canvas')}
                onOpenCanvas={() => showDrawer('canvas')}
                onOpenFrameAdmin={openFrameAdministration}
              />
            </main>
          ) : (
            <>
              <main className="canvas-surface editor-canvas relative min-h-0 min-w-0 flex-1 overflow-hidden">
            <h1 className="sr-only">Lockscreen layout editor</h1>
            {singleFrame ? (
              <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-center p-2">
                <div className="pointer-events-auto max-w-[calc(100%-1rem)]">
                  <FrameOutputStatus
                    enrollment={localEnrollment}
                    output={effectiveOutput}
                    nowMs={now?.getTime() ?? Date.now()}
                    canvasNowMs={localCanvas.syncedNow()}
                    canvasError={localCanvas.error}
                    loading={localCanvas.loading}
                    liveOutputActive={liveOutputActive}
                    editingLocal={showLocalEditor}
                    onToggleLocalEditor={liveOutputActive ? () => setShowLocalEditor((value) => !value) : undefined}
                  />
                </div>
              </div>
            ) : null}
            {liveOutputActive && !showLocalEditor && localCanvas.model ? (
              <div className="isolate h-full w-full">
                <CanvasOutputPreview
                  model={localCanvas.model}
                  clock={localCanvas.clock}
                  syncedNow={localCanvas.syncedNow}
                  night={canvasNight}
                  frameId={viewFrameId}
                />
              </div>
            ) : (
              <Canvas
                editor={editor}
                weather={weather}
                now={now}
                album={layoutAlbum}
                night={store.schedule.night}
                nightPreview={nightPreview}
                overlay={overlay}
                onOverlayChange={setOverlay}
                onToggleNight={() => setNightPreview((value) => !value)}
                onDrop={addItem}
              />
            )}
              </main>

              <aside aria-label="Inspector" className="editor-panel hidden min-h-0 flex-col overflow-hidden border-l border-border lg:flex lg:h-full lg:w-86 lg:shrink-0">
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                  <Inspector
                    editor={editor}
                    customFonts={store.customFonts}
                    albums={liveAlbums}
                    frameName={localDirectoryFrame?.name ?? (viewFrameId === 'home' ? 'Home frame' : viewFrameId)}
                    isActive={store.activeId === state.layoutId}
                    saving={saving}
                    onSave={save}
                    onPreview={() => setPreviewOpen(true)}
                    onExport={exportLayout}
                    onSetOnFrame={() => activate(state.layoutId)}
                    onOpenAlbums={() => {
                      setOpenAlbumId(state.settings.albumId)
                      showDrawer('albums')
                    }}
                    onSavePreset={savePreset}
                  />
                </div>
              </aside>
            </>
          )}

          <EditorDrawer
              id="editor-drawer"
              title={drawerTitle}
              open={activeDrawer !== null}
              onClose={closeDrawer}
              config={activeDrawer ? DRAWER_CONFIGS[activeDrawer] : undefined}
              drawerKey={activeDrawer ?? undefined}
            >
                {activeDrawer === 'frames' && (canManageFrames || singleFrame) && (
                  <FrameAdminPanel
                    key={`${singleFrame ? 'local' : 'console'}:${frameAdminSelectedId ?? ''}:${frameAdminInitialView}`}
                    local={singleFrame}
                    initialSelectedId={frameAdminSelectedId}
                    initialView={frameAdminInitialView}
                  />
                )}
                {canManageFrames && !singleFrame && activeDrawer === 'canvas' && <CanvasAdminPanel />}
                {activeDrawer === 'widgets' && (
                  <LibraryPanel
                    presets={store.presets}
                    onAdd={(payload) => {
                      addItem(payload)
                      closeDrawer()
                    }}
                    onDeletePreset={deletePreset}
                    onClose={closeDrawer}
                  />
                )}
                {activeDrawer === 'layers' && <LayersPanel editor={editor} />}
                {activeDrawer === 'layouts' && (
                  <LayoutsPanel
                    layouts={liveLayouts}
                    activeId={store.activeId}
                    editingId={state.layoutId}
                    onOpen={(id) => {
                      if (id === state.layoutId) return
                      if (dirty) requestDiscard(() => openLayout(id))
                      else openLayout(id)
                    }}
                    onCreate={() => createLayout({ name: 'Untitled layout', widgets: [], settings: state.settings }, 'New layout created')}
                    onDuplicate={(layout) => createLayout({ name: `${layout.name} copy`.slice(0, 80), widgets: layout.widgets, settings: layout.settings }, 'Layout duplicated')}
                    onDelete={deleteLayout}
                    onActivate={activate}
                    onImport={importLayout}
                  />
                )}
                {activeDrawer === 'albums' && <AlbumsPanel albums={liveAlbums} openId={openAlbumId} layoutAlbumId={state.settings.albumId} onOpen={setOpenAlbumId} onCreate={createAlbum} onUpdate={updateAlbum} onDelete={deleteAlbum} onUseOnLayout={attachAlbum} />}
                {activeDrawer === 'fonts' && <FontsPanel customFonts={store.customFonts} onAdd={addFont} onRemove={removeFont} />}
                {activeDrawer === 'schedule' && <SchedulePanel schedule={store.schedule} layouts={liveLayouts} activeId={store.activeId} now={now} onSave={saveSchedule} timezone={localDirectoryFrame?.hostTimezone ?? (singleFrame ? localCanvas.snapshot?.timezone : undefined)} experiences={store.experiences} frameId={viewFrameId} frameName={localDirectoryFrame?.name} layoutName={store.layouts.find((layout) => layout.id === store.activeId)?.name} frames={directoryFrames ?? []} output={effectiveOutput ?? localDirectoryFrame?.output ?? null} onOpenExperiences={() => showDrawer('experiences')} />}
                {activeDrawer === 'experiences' && <ExperiencesPanel experiences={store.experiences} layouts={liveLayouts} onSave={saveExperiences} />}
                {activeDrawer === 'notifications' && <NotificationsPanel />}
                {activeDrawer === 'properties' && (
                  <Inspector
                    editor={editor}
                    customFonts={store.customFonts}
                    albums={liveAlbums}
                    frameName={localDirectoryFrame?.name ?? (viewFrameId === 'home' ? 'Home frame' : viewFrameId)}
                    isActive={store.activeId === state.layoutId}
                    saving={saving}
                    onSave={save}
                    onPreview={() => setPreviewOpen(true)}
                    onExport={exportLayout}
                    onSetOnFrame={() => activate(state.layoutId)}
                    onOpenAlbums={() => {
                      setOpenAlbumId(state.settings.albumId)
                      showDrawer('albums')
                    }}
                    onSavePreset={savePreset}
                  />
                )}
          </EditorDrawer>
        </div>
      </div>
      {previewOpen && (
        <PreviewOverlay
          name={state.name}
          widgets={state.widgets}
          settings={state.settings}
          weather={weather}
          now={now}
          album={layoutAlbum}
          night={nightPreview ? store.schedule.night : null}
          decision={previewDecision}
          canvas={liveOutputActive && localCanvas.model ? {
            model: localCanvas.model,
            clock: localCanvas.clock,
            syncedNow: localCanvas.syncedNow,
            night: canvasNight,
            frameId: viewFrameId,
            title: effectiveOutput?.canvasName ? `Canvas ${effectiveOutput.canvasName}` : 'Canvas',
            detail: [
              effectiveOutput?.albumName ? `Album ${effectiveOutput.albumName}` : null,
              effectiveOutput?.marker != null ? `Slot ${effectiveOutput.marker} of ${effectiveOutput.count ?? effectiveOutput.marker}` : null,
            ].filter(Boolean).join(' · ') || undefined,
          } : null}
          onClose={() => setPreviewOpen(false)}
        />
      )}
      <Toaster theme={theme} position="bottom-center" toastOptions={{ className: 'font-sans' }} />
      </NotificationProvider>
    </LiveDataContext>
  )
}
