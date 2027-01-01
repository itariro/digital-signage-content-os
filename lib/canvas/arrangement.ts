import type { CanvasConfig, CanvasSlot } from '@/lib/types'
import { canvasConfigSchema } from './schema'
import { resolveGridCells } from './geometry'

export type GridPosition = { row: number; col: number }

export type GridOperationErrorCode =
  | 'E_NOT_GRID'
  | 'E_UNKNOWN_SLOT'
  | 'E_DIMENSIONS'
  | 'E_CAPACITY'
  | 'E_OCCUPIED_CELLS'
  | 'E_POSITION'
  | 'E_REFLOW_REQUIRED'
  | 'E_INVALID'

export type GridOperationFailure = {
  ok: false
  code: GridOperationErrorCode
  error: string
}

export type GridOperationResult =
  | { ok: true; config: CanvasConfig }
  | GridOperationFailure

export const MAX_GRID_DIMENSION = 16
export const MAX_CANVAS_SLOTS = 64

function failure(code: GridOperationErrorCode, error: string): GridOperationFailure {
  return { ok: false, code, error }
}

function validDimension(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= MAX_GRID_DIMENSION
}

function assertDimensions(rows: number, columns: number): GridOperationFailure | null {
  if (!validDimension(rows) || !validDimension(columns)) {
    return failure('E_DIMENSIONS', 'Grid dimensions must be between 1 and 16')
  }
  return null
}

function assertPosition(position: GridPosition): GridOperationFailure | null {
  if (
    !Number.isInteger(position.row) ||
    !Number.isInteger(position.col) ||
    position.row < 0 ||
    position.col < 0 ||
    position.row >= MAX_GRID_DIMENSION ||
    position.col >= MAX_GRID_DIMENSION
  ) {
    return failure('E_POSITION', 'Grid position is out of range')
  }
  return null
}

function samePosition(left: GridPosition, right: GridPosition): boolean {
  return left.row === right.row && left.col === right.col
}

/** Configured and occupied grid extent, including legacy implicit coordinates. */
export function gridDimensions(config: CanvasConfig): { rows: number; columns: number } {
  const cells = resolveGridCells(config, config.slots.length)
  let rows = validDimension(config.gridRows ?? 1) ? config.gridRows ?? 1 : 1
  let columns = validDimension(config.gridColumns ?? 1) ? config.gridColumns ?? 1 : 1
  for (const cell of cells) {
    rows = Math.max(rows, cell.row + 1)
    columns = Math.max(columns, cell.col + 1)
  }
  return { rows, columns }
}

export function gridNeedsReflow(config: CanvasConfig): boolean {
  const { rows, columns } = gridDimensions(config)
  return rows > MAX_GRID_DIMENSION || columns > MAX_GRID_DIMENSION
}

function cellsFor(count: number, columns: number): GridPosition[] {
  return Array.from({ length: count }, (_, index) => ({
    row: Math.floor(index / columns),
    col: index % columns,
  }))
}

function validGridConfig(config: CanvasConfig): boolean {
  if (config.slots.length === 0) return true
  const parsed = canvasConfigSchema.safeParse(config)
  if (parsed.success) return true
  // Slot edits must not require unrelated unfinished physical-screen settings.
  return parsed.error.issues.every((issue) => (
    issue.path[0] === 'screenWidthMm' && issue.message === 'Physical units require screen dimensions'
  ))
}

/** Maximum number of slots the current arrangement can hold. */
export function maxCanvasSlots(config: CanvasConfig): number {
  if (config.arrangement !== 'grid') return MAX_CANVAS_SLOTS
  const columns = config.gridColumns !== undefined && validDimension(config.gridColumns)
    ? config.gridColumns
    : Math.max(1, Math.ceil(Math.sqrt(config.slots.length)))
  return Math.min(MAX_CANVAS_SLOTS, MAX_GRID_DIMENSION * columns)
}

/**
 * Reflow legacy grids whose implicit row or column extent exceeds the 16-row
 * limit. Slot order, identity, and tuning stay intact.
 */
export function reflowCanvasGrid(config: CanvasConfig): GridOperationResult {
  const count = config.slots.length
  if (count > MAX_CANVAS_SLOTS) return failure('E_CAPACITY', 'A video wall can contain at most 64 slots.')
  const configuredColumns = validDimension(config.gridColumns ?? 1) ? config.gridColumns ?? 1 : 1
  const columns = Math.min(
    MAX_GRID_DIMENSION,
    Math.max(configuredColumns, Math.ceil(Math.max(1, count) / MAX_GRID_DIMENSION)),
  )
  const rows = count === 0 ? 1 : Math.ceil(count / columns)
  if (!validDimension(rows) || !validDimension(columns)) {
    return failure('E_DIMENSIONS', 'Grid dimensions must be between 1 and 16')
  }
  const cells = cellsFor(count, columns)
  const next: CanvasConfig = {
    ...config,
    arrangement: 'grid',
    gridRows: rows,
    gridColumns: columns,
    slots: config.slots.map((slot, index) => ({ ...slot, cell: cells[index] })),
  }
  if (!validGridConfig(next)) return failure('E_INVALID', 'Could not reflow this grid.')
  return { ok: true, config: next }
}

/** Resize an authored grid while keeping every occupied cell inside it. */
export function resizeCanvasGrid(
  config: CanvasConfig,
  rows: number,
  columns: number,
): GridOperationResult {
  const dimensionError = assertDimensions(rows, columns)
  if (dimensionError) return dimensionError
  if (config.slots.length > rows * columns) {
    return failure('E_CAPACITY', 'The grid must have at least one cell for every existing slot.')
  }
  if (gridNeedsReflow(config)) {
    return failure(
      'E_REFLOW_REQUIRED',
      'This legacy grid uses more than 16 rows or columns. Reflow it before changing grid dimensions.',
    )
  }
  const cells = resolveGridCells(config, config.slots.length)
  if (cells.some((cell) => cell.row >= rows || cell.col >= columns)) {
    return failure('E_OCCUPIED_CELLS', 'Move frames into the smaller grid before reducing its dimensions.')
  }
  const next: CanvasConfig = {
    ...config,
    gridRows: rows,
    gridColumns: columns,
    slots: config.slots.map((slot, index) => ({ ...slot, cell: cells[index] })),
  }
  if (!validGridConfig(next)) return failure('E_INVALID', 'Could not resize this grid.')
  return { ok: true, config: next }
}

/**
 * Add one slot, either at an explicit grid cell or at the next row-major cell.
 * Existing implicit cells are materialized so later resizes keep frames in place.
 */
export function addCanvasSlot(
  config: CanvasConfig,
  slot: CanvasSlot,
  destination?: GridPosition,
): GridOperationResult {
  if (config.slots.length >= maxCanvasSlots(config)) {
    return failure('E_CAPACITY', 'A video wall can contain at most 64 slots.')
  }
  if (config.arrangement !== 'grid') {
    if (destination) return failure('E_NOT_GRID', 'Canvas slot placement requires a grid arrangement')
    return { ok: true, config: { ...config, slots: [...config.slots, slot] } }
  }
  const columns = config.gridColumns !== undefined && validDimension(config.gridColumns)
    ? config.gridColumns
    : Math.max(1, Math.ceil(Math.sqrt(Math.max(1, config.slots.length))))
  const gridConfig = { ...config, gridColumns: columns }
  const existingCells = resolveGridCells(gridConfig, config.slots.length)
  let cell: GridPosition
  if (destination) {
    const positionError = assertPosition(destination)
    if (positionError) return positionError
    if (existingCells.some((entry) => samePosition(entry, destination))) {
      return failure('E_OCCUPIED_CELLS', 'That slot already has a frame.')
    }
    cell = destination
  } else {
    const cells = resolveGridCells({ ...gridConfig, slots: [...config.slots, slot] }, config.slots.length + 1)
    const placed = cells.at(-1)
    if (!placed) {
      return failure('E_DIMENSIONS', 'This grid is full. Increase its rows or columns before adding a slot.')
    }
    cell = placed
  }
  if (cell.row >= MAX_GRID_DIMENSION || cell.col >= MAX_GRID_DIMENSION) {
    return failure('E_DIMENSIONS', 'This grid is full. Increase its rows or columns before adding a slot.')
  }
  const slots = [
    ...config.slots.map((entry, index) => ({ ...entry, cell: existingCells[index] })),
    { ...slot, cell },
  ]
  const gridRows = Math.max(
    validDimension(config.gridRows ?? 1) ? config.gridRows ?? 1 : 1,
    ...slots.map((entry) => (entry.cell?.row ?? 0) + 1),
  )
  if (gridRows > MAX_GRID_DIMENSION) {
    return failure('E_REFLOW_REQUIRED', 'This legacy grid uses more than 16 rows. Reflow it before adding slots.')
  }
  const occupiedColumns = Math.max(1, ...slots.map((entry) => (entry.cell?.col ?? 0) + 1))
  const gridColumns = Math.max(
    validDimension(config.gridColumns ?? 0) ? config.gridColumns ?? 1 : 1,
    occupiedColumns,
  )
  if (gridColumns > MAX_GRID_DIMENSION) {
    return failure('E_DIMENSIONS', 'This grid is full. Increase its rows or columns before adding a slot.')
  }
  const next: CanvasConfig = {
    ...config,
    gridRows,
    gridColumns,
    slots,
  }
  if (!validGridConfig(next)) return failure('E_INVALID', 'Could not add this slot.')
  return { ok: true, config: next }
}

/** Replace the frame assigned to one slot without moving its grid cell. */
export function replaceCanvasSlotFrame(
  config: CanvasConfig,
  slotId: string,
  frameId: string | null,
): GridOperationResult {
  const index = config.slots.findIndex((slot) => slot.id === slotId)
  if (index < 0) return failure('E_UNKNOWN_SLOT', `Unknown canvas slot: ${slotId}`)
  if (frameId && config.slots.some((slot, slotIndex) => slotIndex !== index && slot.frameId === frameId)) {
    return failure('E_OCCUPIED_CELLS', 'That frame is already assigned to this wall.')
  }
  const next: CanvasConfig = {
    ...config,
    slots: config.slots.map((slot, slotIndex) => (
      slotIndex === index ? { ...slot, frameId } : slot
    )),
  }
  if (!validGridConfig(next)) return failure('E_INVALID', 'Could not assign this frame.')
  return { ok: true, config: next }
}

/** Switch to grid mode using the service bounds and structured result. */
export function switchToGridArrangement(config: CanvasConfig): GridOperationResult {
  const count = config.slots.length
  const configuredColumns = config.gridColumns !== undefined && validDimension(config.gridColumns)
    ? config.gridColumns
    : 0
  const columns = Math.min(
    MAX_GRID_DIMENSION,
    Math.max(
      1,
      configuredColumns || Math.ceil(Math.sqrt(count)),
      Math.ceil(count / MAX_GRID_DIMENSION),
    ),
  )
  const rows = Math.min(
    MAX_GRID_DIMENSION,
    Math.max(validDimension(config.gridRows ?? 1) ? config.gridRows ?? 1 : 1, Math.ceil(count / columns)),
  )
  return createGridPreset(config, rows, columns)
}

export function moveCanvasSlot(
  config: CanvasConfig,
  slotId: string,
  destination: GridPosition,
): GridOperationResult {
  if (config.arrangement !== 'grid') return failure('E_NOT_GRID', 'Canvas slot movement requires a grid arrangement')
  const positionError = assertPosition(destination)
  if (positionError) return positionError

  const sourceIndex = config.slots.findIndex((slot) => slot.id === slotId)
  if (sourceIndex < 0) return failure('E_UNKNOWN_SLOT', `Unknown canvas slot: ${slotId}`)

  const positions = resolveGridCells(config, config.slots.length)
  const columns = config.gridColumns ?? Math.max(1, ...positions.map((cell) => cell.col + 1))
  if (destination.col >= columns) {
    return failure('E_POSITION', 'Grid position exceeds configured columns')
  }
  if (config.slots.length > MAX_CANVAS_SLOTS) {
    return failure('E_CAPACITY', 'A video wall can contain at most 64 slots.')
  }
  if (
    gridNeedsReflow(config) ||
    positions.some((cell) => cell.row >= MAX_GRID_DIMENSION || cell.col >= MAX_GRID_DIMENSION)
  ) {
    return failure(
      'E_REFLOW_REQUIRED',
      'This legacy grid uses more than 16 rows or columns. Reflow it before moving slots.',
    )
  }

  const source = positions[sourceIndex]
  if (samePosition(source, destination)) return { ok: true, config }
  const targetIndex = positions.findIndex((cell) => samePosition(cell, destination))
  const occupiedRows = positions.map((cell) => cell.row + 1)

  const next: CanvasConfig = {
    ...config,
    gridColumns: Math.max(columns, destination.col + 1),
    gridRows: Math.max(config.gridRows ?? 1, ...occupiedRows, destination.row + 1),
    slots: config.slots.map((slot, index) => ({
      ...slot,
      cell: index === sourceIndex
        ? destination
        : index === targetIndex
          ? source
          : positions[index],
    })),
  }
  if (!validGridConfig(next)) {
    return failure('E_INVALID', 'This move would create an invalid grid. Reflow the grid and try again.')
  }
  return { ok: true, config: next }
}

export function createGridPreset(
  config: CanvasConfig,
  rows: number,
  columns: number,
): GridOperationResult {
  const dimensionError = assertDimensions(rows, columns)
  if (dimensionError) return dimensionError
  if (config.slots.length > rows * columns) {
    return failure('E_CAPACITY', 'Grid dimensions cannot contain all existing slots')
  }
  const cells = cellsFor(config.slots.length, columns)
  const next: CanvasConfig = {
    ...config,
    arrangement: 'grid',
    gridRows: rows,
    gridColumns: columns,
    slots: config.slots.map((slot, index) => ({
      ...slot,
      cell: cells[index],
    })),
  }
  if (!validGridConfig(next)) return failure('E_INVALID', 'Could not apply this grid preset.')
  return { ok: true, config: next }
}
