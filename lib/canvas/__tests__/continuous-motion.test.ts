import { describe, expect, it } from 'vitest'
import { emptyCanvasConfig } from '@/lib/canvas/defaults'
import { resolveGeometry } from '@/lib/canvas/geometry'
import { layerRendersAt } from '@/lib/canvas/render-model'
import { defaultScene } from '@/lib/canvas/scenes/registry'
import type { DeploymentAlbum } from '@/lib/types'

const config = emptyCanvasConfig()
config.slots = [{ id: "s1", frameId: "a", offset: { x: 0, y: 0 }, rotation: 0, scale: 1 }]
const geometry = resolveGeometry(config)
const scene = { ...defaultScene('sync-test', geometry), durationSec: 10 }
const album: DeploymentAlbum = { id: 'a', name: 'a', scenes: [scene], order: 'sequence', crossfadeMs: 0 }
const slot = geometry.slots[0]
const bar = (gridMs: number, motionMs?: number) => {
  const render = layerRendersAt(album, 1, gridMs, geometry, slot, motionMs)[0].render
  return render?.type === 'sync-test' ? render.state.bar : NaN
}

describe('continuous motion between grid slots', () => {
  it('moves with the motion time while the scene choice stays on the grid', () => {
    expect(bar(1000, 1020)).toBeCloseTo(bar(1020))
    expect(bar(1000, 1020)).not.toBeCloseTo(bar(1000))
  })

  it('never runs past the end of the chosen scene', () => {
    expect(bar(9_990, 10_020)).toBeCloseTo(bar(9_990, 10_000))
  })
})
