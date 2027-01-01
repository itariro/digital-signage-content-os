import { describe, expect, it } from 'vitest'
import { resolveGeometry } from '@/lib/canvas/geometry'
import type { CanvasConfig } from '@/lib/types'

function makeConfig(
  slots: CanvasConfig['slots'],
  gridColumns = 4,
  gridRows?: number,
): CanvasConfig & { gridRows?: number } {
  return {
    arrangement: 'grid',
    gridColumns,
    ...(gridRows === undefined ? {} : { gridRows }),
    gap: 0,
    align: 'start',
    slots,
    background: '#000000',
    markers: 'identify',
    notifications: 'suppress',
    nightMode: 'inherit',
    maxFps: 30,
  }
}

function slot(
  id: string,
  cell?: { row: number; col: number },
): CanvasConfig['slots'][number] {
  return {
    id,
    frameId: `frame-${id}`,
    offset: { x: 0, y: 0 },
    scale: 1,
    ...(cell ? { cell } : {}),
  }
}

describe('canvas explicit grid cells', () => {
  it('preserves normal row-major placement for legacy slots', () => {
    const geometry = resolveGeometry(makeConfig([
      slot('a'),
      slot('b'),
      slot('c'),
      slot('d'),
    ], 2))

    expect(geometry.slots.map((entry) => [entry.x, entry.y])).toEqual([
      [0, 0],
      [1080, 0],
      [0, 1920],
      [1080, 1920],
    ])
  })

  it('supports irregular layouts with empty cells', () => {
    const geometry = resolveGeometry(makeConfig([
      slot('a', { row: 0, col: 0 }),
      slot('b', { row: 0, col: 2 }),
      slot('c', { row: 1, col: 2 }),
    ], 3))

    expect(geometry.slots.map((entry) => [entry.x, entry.y])).toEqual([
      [0, 0],
      [2160, 0],
      [2160, 1920],
    ])

    expect(geometry.width).toBe(3240)
    expect(geometry.height).toBe(3840)
  })

  it('fills unassigned cells without overwriting explicit cells', () => {
    const geometry = resolveGeometry(makeConfig([
      slot('a'),
      slot('b', { row: 0, col: 2 }),
      slot('c'),
    ], 3))

    expect(geometry.slots.map((entry) => [entry.x, entry.y])).toEqual([
      [0, 0],
      [2160, 0],
      [1080, 0],
    ])
  })

  it('supports 64 slots and 16 columns', () => {
    const slots = Array.from({ length: 64 }, (_, index) =>
      slot(`frame-${index}`, {
        row: Math.floor(index / 16),
        col: index % 16,
      }),
    )

    const geometry = resolveGeometry(makeConfig(slots, 16))

    expect(geometry.slots).toHaveLength(64)
    expect(geometry.width).toBe(16 * 1080)
    expect(geometry.height).toBe(4 * 1920)
  })

  it('preserves configured empty edge rows and columns', () => {
    const geometry = resolveGeometry(makeConfig([
      slot('a', { row: 0, col: 0 }),
    ], 4, 3))

    expect(geometry.width).toBe(4 * 1080)
    expect(geometry.height).toBe(3 * 1920)
  })

  it('keeps a legacy grid without gridRows at its occupied width', () => {
    const geometry = resolveGeometry(makeConfig([
      slot('a', { row: 0, col: 0 }),
      slot('b', { row: 0, col: 1 }),
    ], 4))

    expect(geometry.width).toBe(2 * 1080)
    expect(geometry.height).toBe(1920)
  })

  it('preserves the configured grid origin for leading empty cells', () => {
    const geometry = resolveGeometry(makeConfig([
      slot('a', { row: 1, col: 1 }),
    ], 2, 2))

    expect(geometry.width).toBe(2 * 1080)
    expect(geometry.height).toBe(2 * 1920)
    expect(geometry.slots.map((entry) => [entry.x, entry.y])).toEqual([[1080, 1920]])
  })

  it('keeps explicit grid coordinates non-negative with negative offsets', () => {
    const geometry = resolveGeometry(makeConfig([
      { ...slot('a', { row: 0, col: 0 }), offset: { x: -100, y: -50 } },
    ], 2, 2))

    expect(geometry.width).toBe(2 * 1080)
    expect(geometry.height).toBe(2 * 1920)
    expect(geometry.slots.map((entry) => [entry.x, entry.y])).toEqual([[0, 0]])
  })
})
