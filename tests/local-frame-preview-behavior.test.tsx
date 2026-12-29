// @vitest-environment jsdom
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { Editor } from '@/components/editor/editor'
import { createWidget } from '@/lib/widgets'
import type { FrameOutputSummary } from '@/lib/frame-output'
import type { FrameStore } from '@/lib/types'

const canvas = vi.hoisted(() => ({ now: 1_000, localNow: 1_700_000_000_000, effectiveAt: 500, save: vi.fn() }))

vi.mock('@/hooks/use-canvas-output', () => ({
  useCanvasOutput: () => ({
    model: { identify: null, takeover: { deployment: { effectiveAt: canvas.effectiveAt, config: {} } } },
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
}))
vi.mock('@/components/frame/canvas/canvas-output-preview', () => ({
  CanvasOutputPreview: () => <div data-testid="live-preview" />,
}))
vi.mock('@/components/editor/top-bar', () => ({ TopBar: () => null, ThemeToggle: () => null }))
vi.mock('@/components/editor/inspector', () => ({ Inspector: () => null }))
vi.mock('@/components/editor/editor-drawer', () => ({ EditorDrawer: () => null }))
vi.mock('@/components/notifications/notification-provider', () => ({
  NotificationProvider: ({ children }: { children: React.ReactNode }) => children,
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
  schedule: { enabled: false, rules: [], night: {} },
  albums: [],
  presets: [],
  customFonts: [],
  experiences: {},
} as unknown as FrameStore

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
  canvas.save.mockReset()
  canvas.save.mockResolvedValue({ store })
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
})
