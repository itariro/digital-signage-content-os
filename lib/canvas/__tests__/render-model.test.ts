import { describe, expect, it } from 'vitest'
import type { CanvasConfig, CanvasDeployment, CanvasState } from '@/lib/types'
import { resolveGeometry } from '@/lib/canvas/geometry'
import { defaultScene } from '@/lib/canvas/scenes/registry'
import { canvasRenderModel, nextCanvasDeadlineMs } from '@/lib/canvas/render-model'

const config: CanvasConfig = {
  arrangement: 'row', gap: 120, align: 'center',
  slots: [
    { id: 'a', frameId: 'fa', offset: { x: 0, y: 0 }, scale: 1 },
    { id: 'b', frameId: 'fb', offset: { x: 0, y: 0 }, scale: 1 },
  ],
  background: '#000000', markers: 'identify', notifications: 'suppress', nightMode: 'inherit', maxFps: 30,
}
const geometry = resolveGeometry(config)
const marquee = defaultScene('marquee', geometry)

function deployment(overrides: Partial<CanvasDeployment> = {}): CanvasDeployment {
  return {
    canvasId: 'wall',
    name: 'Wall',
    revision: 4,
    effectiveAt: 10_000,
    releaseAt: null,
    slotId: 'a',
    config,
    album: { id: 'album-1', name: 'Album', scenes: [marquee], order: 'sequence', crossfadeMs: 0 },
    ...overrides,
  }
}

function state(overrides: Partial<CanvasState> = {}): CanvasState {
  return { v: 1, active: deployment(), pending: null, identify: null, ...overrides }
}

describe('canvasRenderModel', () => {
  it('resolves the scene and its state at a synced instant', () => {
    const model = canvasRenderModel(state(), 10_500)!
    expect(model.takeover?.slot.slotId).toBe('a')
    expect(model.plan?.scene.id).toBe(marquee.id)
    expect(model.plan?.sceneTimeMs).toBe(500)
    expect(model.plan?.seed).toBe(marquee.seed)
    expect(model.render?.type).toBe('marquee')
    expect(model.identify).toBeNull()
  })

  it('returns a pre-roll model before the first scene and applies the clock offset', () => {
    const preRoll = canvasRenderModel(state(), 9_000)!
    expect(preRoll.takeover?.slot.slotId).toBe('a')
    expect(preRoll.plan).toBeNull()
    expect(preRoll.render).toBeNull()
    expect(canvasRenderModel(state(), 9_000, 1_500)?.plan?.sceneTimeMs).toBe(500)
  })

  it('shows identify only until its deadline', () => {
    const identify = { until: 12_000, canvasName: 'Wall', frameId: 'fa', label: 'Left', marker: 1, count: 2 }
    expect(canvasRenderModel(state({ identify }), 11_000)?.identify?.marker).toBe(1)
    expect(canvasRenderModel(state({ identify }), 12_000)?.identify).toBeNull()
  })

  it('returns identify without a takeover', () => {
    const identify = { until: 12_000, canvasName: 'Wall', frameId: 'fa', label: 'Left', marker: 1, count: 2 }
    const model = canvasRenderModel(state({ active: null, identify }), 11_000)!
    expect(model.takeover).toBeNull()
    expect(model.plan).toBeNull()
    expect(model.render).toBeNull()
    expect(model.slotRect).toBeNull()
    expect(model.identify?.marker).toBe(1)
  })

  it('returns the takeover without a scene when the album is empty', () => {
    const model = canvasRenderModel(state({ active: deployment({ album: null }) }), 11_000)!
    expect(model.takeover?.deployment.canvasId).toBe('wall')
    expect(model.plan).toBeNull()
    expect(model.render).toBeNull()
  })

  it('is null when the deployment has been released', () => {
    expect(canvasRenderModel(state({ active: deployment({ releaseAt: 11_000 }) }), 11_000)).toBeNull()
    expect(canvasRenderModel(null, 11_000)).toBeNull()
  })

  it('is deterministic', () => {
    expect(canvasRenderModel(state(), 12_345)).toEqual(canvasRenderModel(state(), 12_345))
  })

  it('ignores malformed state and deployments instead of throwing', () => {
    const badConfig = { ...deployment(), config: null } as unknown as CanvasState
    const badAlbum = { ...deployment(), album: { id: 'a', name: 'A', scenes: null } } as unknown as CanvasState
    expect(canvasRenderModel({ v: 1, active: badConfig, pending: null, identify: null } as unknown as CanvasState, 11_000)).toBeNull()
    expect(canvasRenderModel({ v: 1, active: badAlbum, pending: null, identify: null } as unknown as CanvasState, 11_000)).toBeNull()
    expect(canvasRenderModel({ v: 1, active: null, pending: null, identify: { until: 20_000 } } as unknown as CanvasState, 11_000)).toBeNull()
    expect(canvasRenderModel('corrupt' as unknown as CanvasState, 11_000)).toBeNull()
  })
})

describe('nextCanvasDeadlineMs', () => {
  it('finds the earliest future canvas deadline', () => {
    const identify = { until: 14_000, canvasName: 'Wall', frameId: 'fa', label: null, marker: 1, count: 2 }
    expect(nextCanvasDeadlineMs(state({
      active: deployment({ effectiveAt: 10_000, releaseAt: 16_000 }),
      pending: deployment({ revision: 5, effectiveAt: 12_000, releaseAt: 18_000 }),
      identify,
    }), 11_000)).toBe(12_000)
  })

  it('includes pre-roll and release deadlines and ignores elapsed ones', () => {
    expect(nextCanvasDeadlineMs(state({
      active: deployment({ effectiveAt: 12_000, releaseAt: 13_000 }),
    }), 11_000)).toBe(12_000)
    expect(nextCanvasDeadlineMs(state({
      active: deployment({ effectiveAt: 10_000, releaseAt: 13_000 }),
    }), 11_000)).toBe(13_000)
    expect(nextCanvasDeadlineMs(state(), 20_000)).toBeNull()
    expect(nextCanvasDeadlineMs(null, 20_000)).toBeNull()
  })

  it('ignores malformed deadlines', () => {
    const corrupt = { v: 1, active: { effectiveAt: 12_000, config: {} }, pending: null, identify: null } as unknown as CanvasState
    expect(nextCanvasDeadlineMs(corrupt, 0)).toBeNull()
    expect(nextCanvasDeadlineMs('corrupt' as unknown as CanvasState, 0)).toBeNull()
  })
})
