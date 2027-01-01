// @vitest-environment jsdom
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { Editor } from '@/components/editor/editor'
import { createWidget } from '@/lib/widgets'
import type { FrameOutputSummary } from '@/lib/frame-output'
import type { FrameStore } from '@/lib/types'

const canvas = vi.hoisted(() => ({
  now: 1_000,
  localNow: 1_700_000_000_000,
  effectiveAt: 500,
  save: vi.fn(),
  model: null as unknown,
  snapshot: { timezone: 'UTC' } as unknown,
}))

vi.mock('@/hooks/use-canvas-output', () => ({
  useCanvasOutput: () => ({
    model: canvas.model,
    snapshot: canvas.snapshot,
    clock: {},
    syncedNow: () => canvas.now,
    loading: false,
    error: null,
  }),
}))
vi.mock('@/hooks/use-frame-store', () => ({
  useFrameStore: (store: FrameStore) => ({ store, call: canvas.save }),
  useWeather: () => null,
}))
vi.mock('@/hooks/use-now', () => ({ useNow: () => new Date(canvas.localNow) }))
vi.mock('@/hooks/use-editor-theme', () => ({ useEditorTheme: () => 'light' }))
vi.mock('@/components/editor/canvas', () => ({
  Canvas: ({ editor }: { editor: { state: { widgets: unknown[] } } }) => (
    <div data-testid="local-editor">{editor.state.widgets.length}</div>
  ),
  useFitScale: () => 0.3,
}))
const previewProps = vi.hoisted(() => ({ night: null as unknown, title: null as unknown }))
const notificationProps = vi.hoisted(() => ({ notifications: null as unknown }))
vi.mock('@/components/frame/canvas/canvas-output-preview', () => ({
  CanvasOutputPreview: (props: { night?: unknown }) => {
    previewProps.night = props.night ?? null
    return <div data-testid="live-preview" />
  },
}))
vi.mock('@/components/editor/top-bar', () => ({
  TopBar: ({ onPreview }: { onPreview?: () => void }) => (
    onPreview ? <button type="button" onClick={onPreview}>Open preview</button> : null
  ),
  ThemeToggle: () => null,
}))
vi.mock('@/components/editor/inspector', () => ({ Inspector: () => null }))
vi.mock('@/components/editor/editor-drawer', () => ({ EditorDrawer: () => null }))
vi.mock('@/components/notifications/notification-provider', () => ({
  NotificationProvider: ({ children, notifications }: { children: React.ReactNode; notifications?: unknown }) => {
    notificationProps.notifications = notifications ?? null
    return children
  },
}))
vi.mock('sonner', () => ({ Toaster: () => null, toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))

const store = {
  activeId: 'l1',
  layouts: [{
    id: 'l1',
    name: 'Morning',
    widgets: [createWidget('clock-digital', { x: 500, y: 500 })],
    settings: { albumId: null, lat: 0, lon: 0, units: 'metric' },
  }],
  schedule: {
    enabled: false,
    rules: [],
    night: { enabled: true, start: '22:00', end: '06:00', brightness: 40, warmth: 20, hideSeconds: false },
  },
  albums: [],
  presets: [],
  customFonts: [],
  experiences: {},
} as unknown as FrameStore

function takeoverModel(overrides: { effectiveAt?: number; releaseAt?: number | null; config?: Record<string, unknown> } = {}) {
  const deployment: Record<string, unknown> = {
    releaseAt: overrides.releaseAt === undefined ? null : overrides.releaseAt,
    config: overrides.config ?? {},
  }
  if (overrides.effectiveAt === undefined) {
    Object.defineProperty(deployment, 'effectiveAt', {
      enumerable: true,
      get: () => canvas.effectiveAt,
    })
  } else {
    deployment.effectiveAt = overrides.effectiveAt
  }
  return { identify: null, takeover: { deployment } }
}

function output(mode: FrameOutputSummary['mode']) {
  return { mode, canvasName: 'Wall', layoutName: 'Morning', albumName: null, marker: null, count: null, effectiveAt: 500 }
}

function directory(...modes: FrameOutputSummary['mode'][]) {
  const fetchMock = vi.fn(async () => {
    const mode = modes.length > 1 ? modes.shift()! : modes[0]
    return new Response(JSON.stringify([{ id: 'home', output: output(mode) }]))
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function renderEditor() {
  const element = () => (
    <SWRConfig value={{ provider: () => new Map() }}>
      {createElement(Editor, { initialStore: store, singleFrame: true })}
    </SWRConfig>
  )
  const view = render(element())
  return { rerender: () => view.rerender(element()) }
}

function selectAllAndDelete() {
  fireEvent.keyDown(window, { key: 'a', metaKey: true })
  fireEvent.keyDown(window, { key: 'Delete' })
}

beforeEach(() => {
  canvas.now = 1_000
  canvas.localNow = 1_700_000_000_000
  canvas.effectiveAt = 500
  canvas.model = takeoverModel()
  canvas.save.mockReset()
  canvas.save.mockResolvedValue({ store })
  canvas.snapshot = { timezone: 'UTC' }
  previewProps.night = null
  notificationProps.notifications = null
  store.experiences = {} as FrameStore['experiences']
  delete store.notifications
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('local editor under live canvas output', () => {
  it('keeps the local editor while the frame directory is unavailable', async () => {
    const fetchMock = vi.fn(async () => new Response('', { status: 500 }))
    vi.stubGlobal('fetch', fetchMock)
    renderEditor()
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())

    expect(screen.getByTestId('local-editor')).toBeTruthy()
    expect(screen.queryByTestId('live-preview')).toBeNull()
  })

  it('switches a scheduled canvas to live at its effective time and refreshes the directory', async () => {
    canvas.now = 400
    const fetchMock = directory('scheduled', 'canvas')
    const view = renderEditor()
    await screen.findByText(/screen still shows/)
    expect(screen.getByTestId('local-editor')).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    canvas.now = 500
    view.rerender()

    expect(screen.getByTestId('live-preview')).toBeTruthy()
    await screen.findByText('Screen: canvas Wall')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('uses the synced canvas clock for the scheduled status countdown', async () => {
    canvas.localNow = 1_700_000_000_000
    canvas.now = canvas.localNow + 60_000
    canvas.effectiveAt = canvas.now + 42_000
    const fetchMock = vi.fn(async () => new Response(JSON.stringify([{
      id: 'home',
      output: {
        mode: 'scheduled',
        preRoll: false,
        layoutId: 'l1',
        layoutName: 'Morning',
        albumName: null,
        canvasId: 'wall-1',
        canvasName: 'Wall',
        canvasRevision: 1,
        slotId: null,
        marker: null,
        count: null,
        effectiveAt: canvas.effectiveAt,
        releaseAt: null,
        identifyUntil: null,
      },
      enrollment: {
        instanceId: 'frame-abc',
        endpointOrigin: 'https://console.example.com',
        paired: true,
        syncEnabled: true,
        lastSyncAt: new Date(canvas.localNow - 120_000).toISOString(),
        lastError: null,
        running: false,
      },
    }])))
    vi.stubGlobal('fetch', fetchMock)
    renderEditor()
    await screen.findByText(/Canvas Wall starts in 42s; screen still shows Morning/)
    expect(screen.getByText(/Synced 2m ago/)).toBeTruthy()
  })

  it('shows a live takeover from the canvas poll before the directory catches up', async () => {
    const fetchMock = directory('local')
    renderEditor()
    await screen.findByTestId('live-preview')

    expect(await screen.findByText('Screen: canvas Wall')).toBeTruthy()
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(2))
  })

  it('keeps the scheduled countdown before a pending deployment starts', async () => {
    canvas.now = 1_000_000
    canvas.model = null
    canvas.snapshot = {
      timezone: 'UTC',
      state: {
        v: 1,
        active: null,
        pending: {
          canvasId: 'wall-1', name: 'Wall', revision: 1, effectiveAt: canvas.now + 42_000, releaseAt: null,
          slotId: 's1',
          config: {
            arrangement: 'row', gap: 0, align: 'center',
            slots: [{ id: 's1', frameId: 'home', offset: { x: 0, y: 0 }, scale: 1 }],
            background: '#000000', markers: 'identify', notifications: 'suppress',
            nightMode: 'inherit', maxFps: 30,
          },
          album: null,
        },
        identify: null,
      },
    }
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify([{
      id: 'home',
      output: {
        mode: 'scheduled',
        preRoll: false,
        layoutId: 'l1',
        layoutName: 'Morning',
        albumName: null,
        canvasId: 'wall-1',
        canvasName: 'Wall',
        canvasRevision: 1,
        slotId: null,
        marker: null,
        count: null,
        effectiveAt: canvas.now + 42_000,
        releaseAt: null,
        identifyUntil: null,
      },
    }]))))
    renderEditor()
    await screen.findByText(/Canvas Wall starts in 42s; screen still shows Morning/)
    expect(screen.getByTestId('local-editor')).toBeTruthy()
  })

  it('falls back to the local editor when the canvas snapshot loses live output', async () => {
    directory('canvas')
    canvas.model = null
    renderEditor()

    expect(screen.getByTestId('local-editor')).toBeTruthy()
    expect(screen.queryByTestId('live-preview')).toBeNull()
    await waitFor(() => expect(screen.queryByText('Screen: canvas Wall')).toBeNull())
  })

  it('shows an active Identify before the directory reports it and hides it when it expires', async () => {
    directory('local')
    canvas.model = {
      identify: { until: 5_000, canvasName: 'Wall', frameId: 'home', label: null, marker: 2, count: 2 },
      takeover: null,
    }
    canvas.now = 4_999
    const view = renderEditor()
    await screen.findByTestId('live-preview')
    expect(screen.getByText('Identifying canvas Wall, slot 2 of 2')).toBeTruthy()

    canvas.now = 5_000
    view.rerender()
    expect(screen.queryByTestId('live-preview')).toBeNull()
    expect(screen.getByTestId('local-editor')).toBeTruthy()
  })

  it('passes active notifications into the preview provider', async () => {
    const notifications = [{
      id: 'notice-1',
      title: 'Fire drill',
      variant: 'warning' as const,
      durationMs: 60_000,
      createdAt: new Date().toISOString(),
    }]
    store.notifications = notifications
    directory('canvas')
    renderEditor()
    await screen.findByTestId('live-preview')
    expect(notificationProps.notifications).toEqual(notifications)
  })

  it('resolves inherited canvas night mode in the frame timezone', async () => {
    canvas.localNow = Date.UTC(2026, 0, 1, 13, 0, 0)
    canvas.model = takeoverModel({ config: { nightMode: 'inherit' } })
    directory('canvas')

    store.experiences = { enabled: false, rules: [], settings: { schoolHolidays: [], timezone: 'UTC' } } as FrameStore['experiences']
    const utcView = renderEditor()
    await screen.findByTestId('live-preview')
    expect(previewProps.night).toBeNull()
    utcView.rerender()

    cleanup()
    canvas.localNow = Date.UTC(2026, 0, 1, 13, 0, 0)
    store.experiences = { enabled: false, rules: [], settings: { schoolHolidays: [], timezone: 'Asia/Tokyo' } } as FrameStore['experiences']
    directory('canvas')
    renderEditor()
    await screen.findByTestId('live-preview')
    expect(previewProps.night).toEqual(store.schedule.night)
  })

  it('ignores editing shortcuts while the live preview hides the editor', async () => {
    directory('canvas')
    renderEditor()
    await screen.findByTestId('live-preview')

    selectAllAndDelete()
    fireEvent.click(screen.getByRole('button', { name: 'Edit local layout' }))

    expect(screen.getByTestId('local-editor').textContent).toBe('1')
    selectAllAndDelete()
    expect(screen.getByTestId('local-editor').textContent).toBe('0')
  })

  it('still saves and handles Escape while the live preview is showing', async () => {
    directory('canvas')
    renderEditor()
    await screen.findByTestId('live-preview')
    fireEvent.click(screen.getByRole('button', { name: 'Edit local layout' }))
    selectAllAndDelete()
    fireEvent.click(screen.getByRole('button', { name: 'Show live output' }))

    fireEvent.keyDown(window, { key: 's', metaKey: true })
    await waitFor(() => expect(canvas.save).toHaveBeenCalledWith('/api/layouts/l1', 'PUT', expect.anything()))
    expect(() => fireEvent.keyDown(window, { key: 'Escape' })).not.toThrow()
  })

  it('closes the preview when Escape is pressed on its focused close button', async () => {
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      unobserve() {}
      disconnect() {}
    })
    directory('canvas')
    renderEditor()
    await screen.findByTestId('live-preview')

    fireEvent.click(screen.getByRole('button', { name: 'Open preview' }))
    const closeButton = await screen.findByRole('button', { name: /Close/ })
    closeButton.focus()
    fireEvent.keyDown(closeButton, { key: 'Escape' })

    expect(screen.queryByRole('dialog', { name: /Preview of/ })).toBeNull()
  })
})
