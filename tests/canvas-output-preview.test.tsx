// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { CanvasOutputPreview } from '@/components/frame/canvas/canvas-output-preview'
import { SYSTEM_CLOCK } from '@/lib/canvas/clock'
import type { CanvasRenderModel } from '@/lib/canvas/render-model'

vi.mock('@/components/frame/canvas/canvas-stage', () => ({
  CanvasStage: ({ viewport }: { viewport?: { width: number; height: number } }) => (
    <div data-testid="stage" data-width={viewport?.width ?? 'window'} data-height={viewport?.height ?? 'window'} />
  ),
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

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('CanvasOutputPreview', () => {
  it('passes the measured container viewport to CanvasStage and does not post reports', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('ResizeObserver', class {
      private callback: ResizeObserverCallback
      constructor(callback: ResizeObserverCallback) { this.callback = callback }
      observe() {
        this.callback([], this as unknown as ResizeObserver)
      }
      disconnect() {}
      unobserve() {}
    })
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 320, bottom: 180, width: 320, height: 180, toJSON: () => ({}),
    } as DOMRect)

    render(
      <CanvasOutputPreview
        model={model}
        clock={SYSTEM_CLOCK}
        syncedNow={() => 1_000}
        night={null}
        frameId="home"
      />,
    )

    const stage = screen.getByTestId('stage')
    expect(stage.getAttribute('data-width')).toBe('320')
    expect(stage.getAttribute('data-height')).toBe('180')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(rectSpy).toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})
