// @vitest-environment jsdom

import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FramePreview } from '@/components/editor/workspace/frame-preview'
import type { Frame } from '@/lib/frame-directory'
import type { FrameStore } from '@/lib/types'
import { DEFAULT_SCHEDULE } from '@/lib/schedule'
import { SYSTEM_CLOCK } from '@/lib/canvas/clock'
import { googleFontHref } from '@/lib/fonts'

const mocks = vi.hoisted(() => ({
  useCanvasOutput: vi.fn(),
  liveCanvasOutput: vi.fn(),
}))

vi.mock('@/hooks/use-canvas-output', () => ({ useCanvasOutput: mocks.useCanvasOutput }))
vi.mock('@/lib/frame-output', () => ({
  summarizeFrameOutput: () => ({ mode: 'local', layoutId: null, canvasName: null, preRoll: false }),
  liveCanvasOutput: mocks.liveCanvasOutput,
}))
vi.mock('@/hooks/use-frame-store', () => ({ useWeather: () => null }))
vi.mock('@/components/frame/canvas/canvas-output-preview', () => ({
  CanvasOutputPreview: () => <div data-testid="live-canvas-preview" />,
}))

const frame: Frame = {
  id: 'physical-1',
  name: 'Lobby display',
  layoutId: null,
  layoutName: null,
  layouts: [],
  resolutionWidth: 1920,
  resolutionHeight: 1080,
  screenWidthMm: null,
  screenHeightMm: null,
}

const canvasFrame: Frame = {
  ...frame,
  output: {
    mode: 'canvas',
    layoutId: null,
    layoutName: null,
    albumName: null,
    canvasId: 'wall-a',
    canvasName: 'Lobby wall',
    canvasRevision: 1,
    slotId: 'slot-a',
    marker: 1,
    count: 4,
    effectiveAt: 0,
    releaseAt: null,
    identifyUntil: null,
    preRoll: false,
  },
}

const store: FrameStore = {
  activeId: null,
  layouts: [],
  presets: [],
  customFonts: [],
  schedule: DEFAULT_SCHEDULE,
  albums: [],
  experiences: { enabled: false, rules: [], settings: { schoolHolidays: [] } },
}

describe('FramePreview', () => {
  beforeEach(() => {
    mocks.useCanvasOutput.mockReturnValue({
      snapshot: null,
      model: {},
      clock: SYSTEM_CLOCK,
      syncedNow: () => Date.parse('2025-01-01T12:00:00.000Z'),
      loading: false,
      error: null,
    })
    mocks.liveCanvasOutput.mockReset()
    mocks.liveCanvasOutput.mockReturnValue({
      mode: 'canvas',
      canvasName: 'Lobby wall',
      marker: 2,
      count: 4,
    })
  })

  it('previews the live canvas output with the frame orientation and resolution', () => {
    render(<FramePreview frame={frame} store={store} now={null} />)

    expect(screen.getByTestId('live-canvas-preview')).toBeTruthy()
    expect(screen.getByText('Lobby wall')).toBeTruthy()
    expect(screen.getByText('Slot 2 of 4')).toBeTruthy()
    expect(screen.getByText('Landscape · 1920 × 1080 px')).toBeTruthy()
    expect(document.querySelector('figure')?.getAttribute('data-orientation')).toBe('landscape')
  })

  it('shows an explicit stale-preview error when live canvas state cannot load', () => {
    mocks.useCanvasOutput.mockReturnValue({
      snapshot: null,
      model: null,
      clock: SYSTEM_CLOCK,
      syncedNow: () => Date.parse('2025-01-01T12:00:00.000Z'),
      loading: false,
      error: 'Request failed',
    })
    mocks.liveCanvasOutput.mockReturnValue(null)

    render(<FramePreview frame={canvasFrame} store={store} now={null} />)

    expect(screen.getByRole('alert').textContent).toContain('Could not load the live canvas preview: Request failed')
  })

  it('loads the selected frame custom fonts for its preview', () => {
    render(<FramePreview frame={frame} store={{ ...store, customFonts: ['Inter'] }} now={null} />)

    expect(document.querySelector(`link[href="${googleFontHref('Inter')}"]`)).toBeTruthy()
  })

  it('keeps the cached canvas preview while flagging a failed refresh as stale', () => {
    mocks.useCanvasOutput.mockReturnValue({
      snapshot: null,
      model: {},
      clock: SYSTEM_CLOCK,
      syncedNow: () => Date.parse('2025-01-01T12:00:00.000Z'),
      loading: false,
      error: 'Request failed',
    })

    render(<FramePreview frame={canvasFrame} store={store} now={null} />)

    expect(screen.getByTestId('live-canvas-preview')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toContain('Could not refresh the live canvas preview: Request failed')
    expect(screen.getByText('Preview may be stale or offline')).toBeTruthy()
    expect(screen.getByText(/Last known output on/)).toBeTruthy()
  })
})
