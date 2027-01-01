import { describe, expect, it } from 'vitest'
import { createGridPreset, moveCanvasSlot } from '@/lib/canvas/arrangement'
import type { CanvasConfig, CanvasSlot } from '@/lib/types'

function slot(id: string, frameId: string | null, cell?: CanvasSlot['cell']): CanvasSlot {
  return {
    id,
    frameId,
    offset: { x: 12, y: -8 },
    scale: 1.25,
    ...(cell ? { cell } : {}),
  }
}

function config(slots: CanvasSlot[], overrides: Partial<CanvasConfig> = {}): CanvasConfig {
  return {
    arrangement: 'grid',
    gridColumns: 2,
    gridRows: 2,
    gap: 0,
    align: 'start',
    slots,
    background: '#000000',
    markers: 'identify',
    notifications: 'suppress',
    nightMode: 'inherit',
    maxFps: 30,
    ...overrides,
  }
}

describe('canvas arrangement operations', () => {
  it('creates a row-major preset without changing slot identity or tuning', () => {
    const current = config([
      slot('a', 'frame-a'),
      slot('b', 'frame-b'),
      slot('c', 'frame-c'),
    ], { arrangement: 'row', gridRows: undefined, gridColumns: undefined })

    const next = createGridPreset(current, 2, 2)

    expect(next.arrangement).toBe('grid')
    expect(next.gridRows).toBe(2)
    expect(next.gridColumns).toBe(2)
    expect(next.slots.map(({ id, frameId, cell }) => [id, frameId, cell])).toEqual([
      ['a', 'frame-a', { row: 0, col: 0 }],
      ['b', 'frame-b', { row: 0, col: 1 }],
      ['c', 'frame-c', { row: 1, col: 0 }],
    ])
    expect(next.slots.map(({ offset, scale }) => [offset, scale])).toEqual([
      [{ x: 12, y: -8 }, 1.25],
      [{ x: 12, y: -8 }, 1.25],
      [{ x: 12, y: -8 }, 1.25],
    ])
  })

  it('moves a legacy slot into a hole after resolving implicit cells', () => {
    const current = config([slot('a', 'frame-a'), slot('b', 'frame-b'), slot('c', 'frame-c')])

    const next = moveCanvasSlot(current, 'b', { row: 1, col: 1 })

    expect(next.slots.map((entry) => entry.cell)).toEqual([
      { row: 0, col: 0 },
      { row: 1, col: 1 },
      { row: 1, col: 0 },
    ])
  })

  it('swaps occupied cells without changing slot identity or frame assignment', () => {
    const current = config([
      slot('a', 'frame-a', { row: 0, col: 0 }),
      slot('b', 'frame-b', { row: 0, col: 1 }),
    ])

    const next = moveCanvasSlot(current, 'a', { row: 0, col: 1 })

    expect(next.slots.map(({ id, frameId, cell }) => [id, frameId, cell])).toEqual([
      ['a', 'frame-a', { row: 0, col: 1 }],
      ['b', 'frame-b', { row: 0, col: 0 }],
    ])
  })

  it('rejects missing slots and cells outside the supported grid', () => {
    const current = config([slot('a', 'frame-a')])

    expect(() => moveCanvasSlot(current, 'missing', { row: 0, col: 0 })).toThrow('Unknown canvas slot')
    expect(() => moveCanvasSlot(current, 'a', { row: 16, col: 0 })).toThrow('Grid position is out of range')
    expect(() => moveCanvasSlot(current, 'a', { row: 0, col: 2 })).toThrow('Grid position exceeds configured columns')
    expect(() => createGridPreset(current, 17, 2)).toThrow('Grid dimensions must be between 1 and 16')
    expect(() => createGridPreset(current, 1, 1)).not.toThrow()
    expect(() => createGridPreset(config([slot('a', 'a'), slot('b', 'b')]), 1, 1))
      .toThrow('Grid dimensions cannot contain all existing slots')
  })
})
