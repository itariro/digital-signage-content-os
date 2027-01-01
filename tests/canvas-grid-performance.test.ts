import { describe, expect, it } from 'vitest'
import { resolveGeometry } from '@/lib/canvas/geometry'
import type { CanvasConfig } from '@/lib/types'

const config: CanvasConfig = {
  arrangement: 'grid',
  gridRows: 8,
  gridColumns: 8,
  gap: 0,
  align: 'start',
  slots: Array.from({ length: 64 }, (_, index) => ({
    id: `slot-${index}`,
    frameId: `frame-${index}`,
    offset: { x: 0, y: 0 },
    scale: 1,
    cell: { row: Math.floor(index / 8), col: index % 8 },
  })),
  background: '#000000',
  markers: 'identify',
  notifications: 'suppress',
  nightMode: 'inherit',
  maxFps: 30,
}

describe('canvas grid geometry performance', () => {
  it('resolves an 8×8 wall within the geometry budget', () => {
    resolveGeometry(config)
    const timings: number[] = []
    let geometry = resolveGeometry(config)
    for (let index = 0; index < 11; index++) {
      const start = performance.now()
      geometry = resolveGeometry(config)
      timings.push(performance.now() - start)
    }

    expect(geometry.slots).toHaveLength(64)
    expect(geometry.width).toBe(8 * 1080)
    expect(geometry.height).toBe(8 * 1920)
    expect(geometry.slots.map((slot) => [slot.x, slot.y])).toEqual(
      Array.from({ length: 64 }, (_, index) => [
        (index % 8) * 1080,
        Math.floor(index / 8) * 1920,
      ]),
    )

    const sorted = [...timings].sort((left, right) => left - right)
    const median = sorted[Math.floor(sorted.length / 2)]
    console.info(`8x8 grid geometry median: ${median.toFixed(1)} ms`)
    expect(median).toBeLessThan(100)
  })
})
