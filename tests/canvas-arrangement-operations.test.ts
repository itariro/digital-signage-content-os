import { describe, expect, it } from 'vitest'
import {
  addCanvasSlot,
  createGridPreset,
  gridDimensions,
  gridNeedsReflow,
  maxCanvasSlots,
  moveCanvasSlot,
  reflowCanvasGrid,
  replaceCanvasSlotFrame,
  resizeCanvasGrid,
  switchToGridArrangement,
  type GridOperationResult,
} from '@/lib/canvas/arrangement'
import { canvasConfigSchema } from '@/lib/canvas/schema'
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

function expectOk(result: GridOperationResult): CanvasConfig {
  if (!result.ok) throw new Error(`Expected success, received ${result.code}: ${result.error}`)
  return result.config
}

describe('canvas arrangement operations', () => {
  it('creates a row-major preset without changing slot identity or tuning', () => {
    const current = config([
      slot('a', 'frame-a'),
      slot('b', 'frame-b'),
      slot('c', 'frame-c'),
    ], { arrangement: 'row', gridRows: undefined, gridColumns: undefined })

    const next = expectOk(createGridPreset(current, 2, 2))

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

  it('lets an empty draft enter grid mode with a 1×1 preset', () => {
    const next = expectOk(createGridPreset(
      config([], { arrangement: 'row', gridRows: undefined, gridColumns: undefined }),
      1,
      1,
    ))
    expect(next).toMatchObject({ arrangement: 'grid', gridRows: 1, gridColumns: 1, slots: [] })
  })

  it('moves a legacy slot into a hole after resolving implicit cells', () => {
    const current = config([slot('a', 'frame-a'), slot('b', 'frame-b'), slot('c', 'frame-c')])

    const next = expectOk(moveCanvasSlot(current, 'b', { row: 1, col: 1 }))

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

    const next = expectOk(moveCanvasSlot(current, 'a', { row: 0, col: 1 }))

    expect(next.slots.map(({ id, frameId, cell }) => [id, frameId, cell])).toEqual([
      ['a', 'frame-a', { row: 0, col: 1 }],
      ['b', 'frame-b', { row: 0, col: 0 }],
    ])
  })

  it('keeps a 16-slot single-column legacy grid movable', () => {
    const slots = Array.from({ length: 16 }, (_, index) => slot(`s${index}`, `f${index}`))
    const current = config(slots, { gridColumns: 1, gridRows: undefined })

    const next = expectOk(moveCanvasSlot(current, 's0', { row: 15, col: 0 }))

    expect(next.gridRows).toBe(16)
    expect(canvasConfigSchema.safeParse(next).success).toBe(true)
  })

  it('rejects moving slots in a legacy grid that needs reflow', () => {
    const slots = Array.from({ length: 17 }, (_, index) => slot(`s${index}`, `f${index}`))
    const current = config(slots, { gridColumns: 1, gridRows: undefined, gap: 0 })
    current.slots = current.slots.map((entry) => ({ ...entry, scale: 0.5, offset: { x: 0, y: 0 } }))

    const result = moveCanvasSlot(current, 's0', { row: 1, col: 0 })

    expect(result).toMatchObject({ ok: false, code: 'E_REFLOW_REQUIRED' })
    expect(gridNeedsReflow(current)).toBe(true)
  })

  it('reflows a 17-row legacy grid into a valid arrangement', () => {
    const slots = Array.from({ length: 17 }, (_, index) => slot(`s${index}`, `f${index}`))
    const current = config(slots, { gridColumns: 1, gridRows: undefined })
    current.slots = current.slots.map((entry) => ({ ...entry, scale: 0.5, offset: { x: 0, y: 0 } }))

    const next = expectOk(reflowCanvasGrid(current))

    expect(gridDimensions(next)).toEqual({ rows: 9, columns: 2 })
    expect(gridNeedsReflow(next)).toBe(false)
    expect(next.slots).toHaveLength(17)
    expect(canvasConfigSchema.safeParse(next).success).toBe(true)
  })

  it('validates grid dimension changes through the service operation', () => {
    const current = config([
      slot('a', 'frame-a', { row: 0, col: 0 }),
      slot('b', 'frame-b', { row: 1, col: 0 }),
    ])
    expect(expectOk(resizeCanvasGrid(current, 3, 4))).toMatchObject({ gridRows: 3, gridColumns: 4 })
    expect(resizeCanvasGrid(current, 0, 4)).toMatchObject({ ok: false, code: 'E_DIMENSIONS' })
    expect(resizeCanvasGrid(current, 1, 1)).toMatchObject({ ok: false, code: 'E_CAPACITY' })
    expect(resizeCanvasGrid(current, 2, 1)).toMatchObject({ ok: true })
    expect(resizeCanvasGrid(config([
      slot('a', 'frame-a', { row: 1, col: 0 }),
      slot('b', 'frame-b', { row: 0, col: 0 }),
    ]), 1, 2)).toMatchObject({ ok: false, code: 'E_OCCUPIED_CELLS' })
  })

  it('materializes implicit cells so widening a wall does not move frames', () => {
    const current = config([
      slot('a', 'frame-a'),
      slot('b', 'frame-b'),
      slot('c', 'frame-c'),
    ], { gridColumns: 2, gridRows: 2 })
    current.slots = current.slots.map((entry) => ({ ...entry, cell: undefined }))

    const next = expectOk(resizeCanvasGrid(current, 2, 3))

    expect(next.slots.map((entry) => entry.cell)).toEqual([
      { row: 0, col: 0 },
      { row: 0, col: 1 },
      { row: 1, col: 0 },
    ])
    expect(canvasConfigSchema.safeParse(next).success).toBe(true)
  })

  it('adds grid slots through the service using all resolved row extents', () => {
    const current = config([
      slot('a', 'frame-a', { row: 3, col: 0 }),
    ], { gridColumns: 2, gridRows: undefined })

    const next = expectOk(addCanvasSlot(current, {
      id: 'new',
      frameId: 'frame-b',
      offset: { x: 0, y: 0 },
      scale: 1,
    }))

    expect(next.gridRows).toBe(4)
    expect(next.slots.at(-1)?.cell).toEqual({ row: 0, col: 0 })
    expect(maxCanvasSlots(config([], { gridColumns: 2 }))).toBe(32)
  })

  it('adds a fifth slot to a legacy four-slot grid without changing its layout', () => {
    const current = config([
      slot('a', 'frame-a'),
      slot('b', 'frame-b'),
      slot('c', 'frame-c'),
      slot('d', 'frame-d'),
    ], { arrangement: 'grid', gridColumns: undefined, gridRows: undefined })

    const next = expectOk(addCanvasSlot(current, {
      id: 'new',
      frameId: 'frame-e',
      offset: { x: 0, y: 0 },
      scale: 1,
    }))

    expect(next.slots.map((entry) => [entry.id, entry.cell])).toEqual([
      ['a', { row: 0, col: 0 }],
      ['b', { row: 0, col: 1 }],
      ['c', { row: 1, col: 0 }],
      ['d', { row: 1, col: 1 }],
      ['new', { row: 2, col: 0 }],
    ])
    expect(next).toMatchObject({ gridRows: 3, gridColumns: 2 })
    expect(canvasConfigSchema.safeParse(next).success).toBe(true)
  })

  it('replaces the frame in an occupied slot through the service', () => {
    const current = config([
      slot('a', 'frame-a', { row: 0, col: 0 }),
      slot('b', 'frame-b', { row: 0, col: 1 }),
    ])
    const next = expectOk(replaceCanvasSlotFrame(current, 'a', 'frame-c'))
    expect(next.slots.map((entry) => [entry.id, entry.frameId, entry.cell])).toEqual([
      ['a', 'frame-c', { row: 0, col: 0 }],
      ['b', 'frame-b', { row: 0, col: 1 }],
    ])
    expect(replaceCanvasSlotFrame(current, 'missing', 'frame-c')).toMatchObject({
      ok: false,
      code: 'E_UNKNOWN_SLOT',
    })
    expect(replaceCanvasSlotFrame(current, 'a', 'frame-b')).toMatchObject({
      ok: false,
      code: 'E_OCCUPIED_CELLS',
    })
  })

  it('replaces slot frames before physical screen settings are filled in', () => {
    const current = config([
      slot('a', 'frame-a', { row: 0, col: 0 }),
    ], { unitMode: 'physical' })

    const next = expectOk(replaceCanvasSlotFrame(current, 'a', 'frame-b'))

    expect(next.slots[0].frameId).toBe('frame-b')
  })

  it('adds a grid slot at an explicit destination without moving existing frames', () => {
    const current = config([
      slot('a', 'frame-a', { row: 0, col: 0 }),
    ])

    const next = expectOk(addCanvasSlot(current, {
      id: 'new',
      frameId: 'frame-b',
      offset: { x: 0, y: 0 },
      scale: 1,
    }, { row: 1, col: 1 }))

    expect(next.slots.map((entry) => [entry.id, entry.cell])).toEqual([
      ['a', { row: 0, col: 0 }],
      ['new', { row: 1, col: 1 }],
    ])
    expect(canvasConfigSchema.safeParse(next).success).toBe(true)
  })

  it('switches an empty canvas to grid mode through the service', () => {
    const next = expectOk(switchToGridArrangement(config([], {
      arrangement: 'row',
      gridColumns: undefined,
      gridRows: undefined,
    })))
    expect(next).toMatchObject({ arrangement: 'grid', gridRows: 1, gridColumns: 1, slots: [] })
  })

  it('keeps the inferred column count for legacy grids without gridColumns', () => {
    const legacy = config(Array.from({ length: 16 }, (_, index) => slot(`s${index}`, `f${index}`)), {
      arrangement: 'grid',
      gridColumns: undefined,
      gridRows: undefined,
    })
    expect(maxCanvasSlots(legacy)).toBe(64)

    const nineSlots = config(Array.from({ length: 9 }, (_, index) => slot(`s${index}`, `f${index}`)), {
      arrangement: 'row',
      gridColumns: undefined,
      gridRows: undefined,
    })
    expect(expectOk(switchToGridArrangement(nineSlots))).toMatchObject({ gridRows: 3, gridColumns: 3 })
  })

  it('rejects missing slots and cells outside the supported grid', () => {
    const current = config([slot('a', 'frame-a')])

    expect(moveCanvasSlot(current, 'missing', { row: 0, col: 0 })).toMatchObject({
      ok: false,
      code: 'E_UNKNOWN_SLOT',
      error: 'Unknown canvas slot: missing',
    })
    expect(moveCanvasSlot(current, 'a', { row: 16, col: 0 })).toMatchObject({
      ok: false,
      code: 'E_POSITION',
      error: 'Grid position is out of range',
    })
    expect(moveCanvasSlot(current, 'a', { row: 0, col: 2 })).toMatchObject({
      ok: false,
      code: 'E_POSITION',
      error: 'Grid position exceeds configured columns',
    })
    expect(createGridPreset(current, 17, 2)).toMatchObject({
      ok: false,
      code: 'E_DIMENSIONS',
      error: 'Grid dimensions must be between 1 and 16',
    })
    expect(createGridPreset(current, 1, 1)).toMatchObject({ ok: true })
    expect(createGridPreset(config([slot('a', 'a'), slot('b', 'b')]), 1, 1)).toMatchObject({
      ok: false,
      code: 'E_CAPACITY',
      error: 'Grid dimensions cannot contain all existing slots',
    })
  })
})
