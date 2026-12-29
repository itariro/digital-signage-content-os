// @vitest-environment jsdom
import type { ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { PreviewOverlay } from '@/components/editor/preview-overlay'
import { NotificationProvider } from '@/components/notifications/notification-provider'
import { SYSTEM_CLOCK } from '@/lib/canvas/clock'
import type { CanvasRenderModel } from '@/lib/canvas/render-model'
import { DEFAULT_SETTINGS } from '@/lib/store'

vi.mock('@/components/frame/canvas/canvas-output-preview', () => ({
  CanvasOutputPreview: () => <div data-testid="canvas-output-preview" />,
}))

const model: CanvasRenderModel = {
  takeover: null,
  plan: null,
  render: null,
  identify: null,
  layers: [],
  slotRect: null,
  bezelMode: 'show',
  gaps: [],
}

function renderOverlay(props: ComponentProps<typeof PreviewOverlay>) {
  return render(
    <NotificationProvider>
      <PreviewOverlay {...props} />
    </NotificationProvider>,
  )
}

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const base = {
  name: 'Local Layout',
  widgets: [],
  settings: DEFAULT_SETTINGS,
  weather: null,
  now: new Date('2026-12-29T12:00:00.000Z'),
  album: null,
  night: null,
  onClose: vi.fn(),
}

describe('PreviewOverlay', () => {
  it('keeps the local preview when no canvas output is passed', () => {
    renderOverlay(base)
    expect(screen.getByRole('dialog', { name: 'Preview of Local Layout' })).toBeTruthy()
    expect(screen.getByText(/Live preview at/)).toBeTruthy()
    expect(screen.queryByTestId('canvas-output-preview')).toBeNull()
  })

  it('shows the canvas output and source title when canvas preview is active', () => {
    renderOverlay({
      ...base,
      canvas: {
        model,
        clock: SYSTEM_CLOCK,
        syncedNow: () => 1_000,
        night: null,
        frameId: 'home',
        title: 'Canvas Preview Wall',
        detail: 'Album Wall Album · Slot 1 of 1',
      },
    })
    expect(screen.getByRole('dialog', { name: 'Preview of Canvas Preview Wall' })).toBeTruthy()
    expect(screen.getByText(/Live canvas output · Album Wall Album · Slot 1 of 1/)).toBeTruthy()
    expect(screen.getByTestId('canvas-output-preview')).toBeTruthy()
  })
})
