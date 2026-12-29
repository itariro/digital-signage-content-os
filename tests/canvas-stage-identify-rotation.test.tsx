// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { CanvasStage } from '@/components/frame/canvas/canvas-stage'
import { SYSTEM_CLOCK } from '@/lib/canvas/clock'
import type { CanvasRenderModel } from '@/lib/canvas/render-model'

const model = {
  takeover: {
    deployment: {
      canvasId: 'canvas-1',
      name: 'Rotated Wall',
      revision: 1,
      effectiveAt: 0,
      releaseAt: null,
      slotId: 'slot-a',
      album: null,
      config: {
        arrangement: 'row',
        gap: 0,
        align: 'center',
        slots: [{ id: 'slot-a', frameId: 'home', offset: { x: 0, y: 0 }, scale: 1, rotation: 90 }],
        background: '#000000',
        markers: 'identify',
        notifications: 'suppress',
        nightMode: 'inherit',
        maxFps: 30,
      },
    },
    geometry: {
      width: 1920,
      height: 1080,
      slots: [{
        slotId: 'slot-a',
        index: 0,
        marker: 1,
        x: 0,
        y: 0,
        w: 1920,
        h: 1080,
        scale: 1,
        rotation: 90,
      }],
      gaps: [],
    },
    slot: {
      slotId: 'slot-a',
      index: 0,
      marker: 1,
      x: 0,
      y: 0,
      w: 1920,
      h: 1080,
      scale: 1,
      rotation: 90,
    },
  },
  plan: null,
  render: null,
  identify: {
    until: 5_000,
    canvasName: 'Rotated Wall',
    frameId: 'home',
    label: null,
    marker: 3,
    count: 4,
  },
  layers: [],
  slotRect: '1920×1080 cpx @ 0,0',
  bezelMode: 'show',
  gaps: [],
} as unknown as CanvasRenderModel

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('CanvasStage identify overlay', () => {
  it('rotates identify with the slot transform', () => {
    vi.stubGlobal('requestAnimationFrame', () => 0)
    vi.stubGlobal('cancelAnimationFrame', () => {})
    render(
      <CanvasStage
        model={model}
        clock={SYSTEM_CLOCK}
        syncedNow={() => 0}
        night={null}
        frameId="home"
        viewport={{ width: 960, height: 540 }}
      />,
    )

    let node: HTMLElement | null = screen.getByText('Rotated Wall')
    let rotatedAncestor: HTMLElement | null = null
    while (node && node !== document.body) {
      if ((node.getAttribute('style') ?? '').includes('rotate(90deg)')) {
        rotatedAncestor = node
        break
      }
      node = node.parentElement
    }
    expect(rotatedAncestor).not.toBeNull()
    expect(rotatedAncestor?.getAttribute('style')).toContain('container-type: size')
  })
})
