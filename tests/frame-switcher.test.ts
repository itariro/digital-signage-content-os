import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { filterFrameDirectory } from '@/lib/frame-directory'

const state = vi.hoisted(() => ({ frames: [] as unknown }))

vi.mock('swr', () => ({
  default: () => ({ data: state.frames, mutate: vi.fn() }),
}))

// Base UI keeps closed popover content unmounted; force it open so the frame
// list is part of the render tree, as it is when a user opens the switcher.
vi.mock('@/components/ui/popover', () => ({
  Popover: ({ children }: { children: React.ReactNode }) => createElement('div', null, children),
  PopoverTrigger: ({ children }: { children: React.ReactNode }) => createElement('div', null, children),
  PopoverContent: ({ children }: { children: React.ReactNode }) => createElement('div', null, children),
}))

import { fetchFrames, FrameSwitcher } from '@/components/editor/frame-switcher'

function render(props: { currentFrameId?: string; localNowMs?: number; canvasNowMs?: number } = {}) {
  return renderToStaticMarkup(createElement(FrameSwitcher, {
    currentFrameId: 'home',
    onSelectFrame: () => true,
    ...props,
  }))
}

const frame = {
  id: 'home',
  name: 'Home',
  layoutId: null,
  layoutName: null,
  layouts: [],
  resolutionWidth: 1920,
  resolutionHeight: 1080,
  screenWidthMm: null,
  screenHeightMm: null,
}

function mockFetch(status: number, body: unknown) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }))
}

afterEach(() => {
  vi.unstubAllGlobals()
  state.frames = []
})

describe('FrameSwitcher frame list', () => {
  it('renders frames returned as an array', () => {
    state.frames = [frame]
    const html = render()
    expect(html).toContain('Home')
    expect(html).toContain('Local')
    const homeButton = html.match(/<button[^>]*aria-label="Select Home"[^>]*>/)?.[0] ?? ''
    expect(homeButton).toContain('aria-pressed="true"')
  })

  it('renders an empty list when /api/frames returns an error object', () => {
    state.frames = { error: 'not_found' }
    expect(() => render()).not.toThrow()
    expect(render()).not.toContain('not_found')
  })

  it('renders an empty list when /api/frames returns null', () => {
    state.frames = null
    expect(() => render()).not.toThrow()
  })

  it('renders enrollment and canvas output metadata when present', () => {
    state.frames = [{
      ...frame,
      id: 'inst-1',
      name: 'Lobby screen',
      output: {
        mode: 'canvas',
        layoutId: 'l1',
        layoutName: 'Local Layout',
        albumName: 'Sync Check',
        canvasId: 'wall-1',
        canvasName: 'Preview Wall',
        canvasRevision: 2,
        slotId: 's1',
        marker: 2,
        count: 3,
        effectiveAt: 1,
        releaseAt: null,
        identifyUntil: null,
      },
      enrollment: {
        instanceId: 'inst-1',
        endpointOrigin: 'https://console.example.com',
        paired: true,
        syncEnabled: true,
        lastSyncAt: new Date().toISOString(),
        lastError: null,
        running: false,
      },
    }]
    const html = render({ currentFrameId: 'inst-1' })
    expect(html).toContain('Enrolled as')
    expect(html).toContain('inst-1')
    expect(html).toContain('console.example.com')
    expect(html).not.toContain('https://console.example.com')
    expect(html).toContain('Screen: canvas Preview Wall, album Sync Check, slot 2 of 3')
    expect(html).toContain('Local layout is overridden while the canvas is active.')
  })

  it('shows scheduled marker, count and synced countdown without an override note', () => {
    const localNow = Date.parse('2026-12-29T12:00:00.000Z')
    const canvasNow = localNow + 60_000
    state.frames = [{
      ...frame,
      id: 'inst-1',
      name: 'Lobby screen',
      output: {
        mode: 'scheduled',
        preRoll: false,
        layoutId: 'l1',
        layoutName: 'Morning',
        albumName: 'Sync Check',
        canvasId: 'wall-1',
        canvasName: 'Preview Wall',
        canvasRevision: 2,
        slotId: 's2',
        marker: 2,
        count: 3,
        effectiveAt: canvasNow + 42_000,
        releaseAt: null,
        identifyUntil: null,
      },
      enrollment: {
        instanceId: 'inst-1',
        endpointOrigin: 'https://console.example.com',
        paired: true,
        syncEnabled: true,
        lastSyncAt: new Date(localNow - 120_000).toISOString(),
        lastError: null,
        running: false,
      },
    }]
    const html = render({ currentFrameId: 'inst-1', localNowMs: localNow, canvasNowMs: canvasNow })
    expect(html).toContain('Scheduled canvas Preview Wall, album Sync Check, slot 2 of 3 starts in 42s; screen still shows Morning')
    expect(html).toContain('Synced 2m ago')
    expect(html).not.toContain('Local layout is overridden')
  })

  it('shows pre-roll screen wording in the directory', () => {
    state.frames = [{
      ...frame,
      output: {
        mode: 'scheduled',
        preRoll: true,
        layoutId: 'l1',
        layoutName: 'Morning',
        albumName: null,
        canvasId: 'wall-1',
        canvasName: 'Preview Wall',
        canvasRevision: 2,
        slotId: 's2',
        marker: 2,
        count: 3,
        effectiveAt: 1,
        releaseAt: null,
        identifyUntil: null,
      },
    }]
    const html = render({ canvasNowMs: 0 })
    expect(html).toContain('screen shows canvas background, slot 2 of 3')
  })

  it('shows the configured layout badge while the output summary shows the effective layout', () => {
    state.frames = [{
      ...frame,
      layoutId: 'l1',
      layoutName: 'Morning',
      layouts: [{ id: 'l1', name: 'Morning' }, { id: 'l2', name: 'Evening' }],
      output: {
        mode: 'local',
        layoutId: 'l2',
        layoutName: 'Evening',
        albumName: null,
        canvasId: null,
        canvasName: null,
        canvasRevision: null,
        slotId: null,
        marker: null,
        count: null,
        effectiveAt: null,
        releaseAt: null,
        identifyUntil: null,
        preRoll: false,
      },
    }]
    const html = render()
    expect(html).toContain('Screen: local layout Evening')
    expect(html).toMatch(/<span[^>]*>Morning<\/span>/)
    expect(html).not.toContain('data-slot="select-value"')
  })

  it('shows a sync error instead of unpaired status', () => {
    state.frames = [{
      ...frame,
      enrollment: {
        instanceId: 'inst-1',
        endpointOrigin: 'https://console.example.com',
        paired: false,
        syncEnabled: true,
        lastSyncAt: null,
        lastError: 'Sync rejected (401)',
        running: false,
      },
    }]
    const html = render()
    expect(html).toContain('Sync rejected (401)')
    expect(html).not.toContain('Sync not configured')
    expect(html).toContain('Enrolled as inst-1 at console.example.com')
  })
})

describe('filterFrameDirectory', () => {
  it('filters by type, wall and search while keeping attention items separate', () => {
    const frames = [
      { ...frame, type: 'physical' as const, id: 'lobby', name: 'Lobby', layoutName: 'Morning' },
      { ...frame, type: 'local' as const, id: 'home', name: 'Home', layoutName: 'Lobby fallback' },
      { ...frame, type: 'virtual' as const, id: 'preview', name: 'Preview', wall: { id: 'wall-1', name: 'Lobby wall', state: 'draft' as const, row: 1, col: 1 } },
      { ...frame, type: 'virtual' as const, id: 'revoked', name: 'Former display', needsAttention: 'revoked' as const },
    ]
    expect(filterFrameDirectory(frames, 'physical', '').frames.map((entry) => entry.id)).toEqual(['lobby'])
    expect(filterFrameDirectory(frames, 'virtual', '').frames.map((entry) => entry.id)).toEqual(['preview'])
    expect(filterFrameDirectory(frames, 'walls', '').frames.map((entry) => entry.id)).toEqual(['preview'])
    expect(filterFrameDirectory(frames, 'all', 'morning').frames.map((entry) => entry.id)).toEqual(['lobby'])
    expect(filterFrameDirectory(frames, 'all', 'former')).toMatchObject({
      frames: [],
      attentionFrames: [{ id: 'revoked' }],
    })
  })
})

describe('fetchFrames', () => {
  it('returns the frame array from a successful response', async () => {
    mockFetch(200, [frame])
    await expect(fetchFrames('/api/frames')).resolves.toEqual([frame])
  })

  it('rejects an error payload instead of passing it to the component', async () => {
    mockFetch(404, { error: 'not_found' })
    await expect(fetchFrames('/api/frames')).rejects.toThrow('HTTP 404')
  })

  it('rejects a successful response that is not an array', async () => {
    mockFetch(200, { frames: [frame] })
    await expect(fetchFrames('/api/frames')).rejects.toThrow('Unexpected frames response')
  })
})
