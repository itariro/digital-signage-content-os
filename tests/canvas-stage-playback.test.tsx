// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CanvasStage } from '@/components/frame/canvas/canvas-stage'
import { SYSTEM_CLOCK } from '@/lib/canvas/clock'
import { resolveGeometry } from '@/lib/canvas/geometry'
import { canvasRenderModel } from '@/lib/canvas/render-model'
import { defaultScene } from '@/lib/canvas/scenes/registry'
import type { CanvasConfig, CanvasDeployment, CanvasLayer, CanvasScene, CanvasState } from '@/lib/types'

const { paintScene } = vi.hoisted(() => ({ paintScene: vi.fn() }))

vi.mock('@/components/frame/canvas/canvas-frame-scene', () => ({
  paintScene,
  CanvasFrameScene: () => null,
}))

const config: CanvasConfig = {
  arrangement: 'row',
  gap: 0,
  align: 'center',
  slots: [{ id: 'slot-a', frameId: 'home', offset: { x: 0, y: 0 }, scale: 1 }],
  background: '#000000',
  markers: 'never',
  notifications: 'suppress',
  nightMode: 'inherit',
  maxFps: 30,
  bezelMode: 'show',
  unitMode: 'pixels',
}
const geometry = resolveGeometry(config)
const catalog = { ...defaultScene('color-field', geometry), id: 'catalog', durationSec: 60 } as CanvasScene
const marquee = { ...defaultScene('marquee', geometry), id: 'marquee', durationSec: 60 } as CanvasScene

function stateFor(layers: CanvasLayer[]): CanvasState {
  const deployment: CanvasDeployment = {
    canvasId: 'wall',
    name: 'Wall',
    revision: 1,
    effectiveAt: 10_000,
    releaseAt: null,
    slotId: 'slot-a',
    config,
    album: {
      id: 'album-1',
      name: 'Album',
      scenes: layers[0].scenes,
      order: 'sequence',
      crossfadeMs: 0,
      layers,
      transition: { kind: 'wipe', durationMs: 100, direction: 'left' },
    },
  }
  return { v: 1, active: deployment, pending: null, identify: null }
}

function baseLayer(): CanvasLayer {
  return { id: 'base', name: 'Base', enabled: true, scenes: [catalog], order: 'sequence', crossfadeMs: 0 }
}

function topLayer(): CanvasLayer {
  return { id: 'top', name: 'Top', enabled: true, scenes: [marquee], order: 'sequence', crossfadeMs: 0 }
}

function mount(layers: CanvasLayer[]) {
  let now = 10_000
  let frame: FrameRequestCallback | null = null
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frame = callback
    return 1
  })
  vi.stubGlobal('cancelAnimationFrame', () => {})
  const state = stateFor(layers)
  const model = canvasRenderModel(state, now)!
  const view = render(
    <CanvasStage
      model={model}
      clock={SYSTEM_CLOCK}
      syncedNow={() => now}
      night={null}
      frameId="home"
      viewport={{ width: 1920, height: 1080 }}
    />,
  )
  const tick = () => act(() => { frame?.(0) })
  return {
    tick,
    setNow: (value: number) => { now = value },
    wrappers: () =>
      [...view.container.querySelectorAll<HTMLElement>('div')].filter((element) => element.style.clipPath !== ''),
  }
}

afterEach(() => {
  cleanup()
  paintScene.mockReset()
  vi.unstubAllGlobals()
})

describe('canvas playback cadence', () => {
  it('repaints only continuous layers between grid slots but masks every layer', () => {
    const stage = mount([baseLayer(), topLayer()])
    stage.tick()
    expect(paintScene).toHaveBeenCalledTimes(2)
    paintScene.mockClear()

    stage.setNow(10_010)
    stage.tick()

    expect(paintScene).toHaveBeenCalledTimes(1)
    expect((paintScene.mock.calls[0][0] as { type: string }).type).toBe('marquee')
    const wrappers = stage.wrappers()
    expect(wrappers).toHaveLength(2)
    expect(wrappers[0].style.clipPath).toContain('90%')
    expect(wrappers[1].style.clipPath).toBe(wrappers[0].style.clipPath)
  })

  it('advances a catalog-only wipe without repainting the catalog canvas', () => {
    const stage = mount([baseLayer()])
    stage.tick()
    expect(paintScene).toHaveBeenCalledTimes(1)
    paintScene.mockClear()

    stage.setNow(10_010)
    stage.tick()

    expect(paintScene).not.toHaveBeenCalled()
    const wrappers = stage.wrappers()
    expect(wrappers).toHaveLength(1)
    expect(wrappers[0].style.clipPath).toContain('90%')
  })
})
