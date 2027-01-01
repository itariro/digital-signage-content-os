import type { CanvasConfig } from '@/lib/types'
import { resolveGridCells } from './geometry'

export type GridPosition = { row: number; col: number }

const MAX_GRID_DIMENSION = 16

function assertDimensions(rows: number, columns: number): void {
  if (
    !Number.isInteger(rows) ||
    !Number.isInteger(columns) ||
    rows < 1 ||
    columns < 1 ||
    rows > MAX_GRID_DIMENSION ||
    columns > MAX_GRID_DIMENSION
  ) {
    throw new RangeError('Grid dimensions must be between 1 and 16')
  }
}

function assertPosition(position: GridPosition): void {
  if (
    !Number.isInteger(position.row) ||
    !Number.isInteger(position.col) ||
    position.row < 0 ||
    position.col < 0 ||
    position.row >= MAX_GRID_DIMENSION ||
    position.col >= MAX_GRID_DIMENSION
  ) {
    throw new RangeError('Grid position is out of range')
  }
}

function samePosition(left: GridPosition, right: GridPosition): boolean {
  return left.row === right.row && left.col === right.col
}

export function moveCanvasSlot(
  config: CanvasConfig,
  slotId: string,
  destination: GridPosition,
): CanvasConfig {
  if (config.arrangement !== 'grid') throw new Error('Canvas slot movement requires a grid arrangement')
  assertPosition(destination)

  const sourceIndex = config.slots.findIndex((slot) => slot.id === slotId)
  if (sourceIndex < 0) throw new Error(`Unknown canvas slot: ${slotId}`)

  const positions = resolveGridCells(config, config.slots.length)
  const columns = config.gridColumns ?? Math.max(1, ...positions.map((cell) => cell.col + 1))
  if (destination.col >= columns) throw new RangeError('Grid position exceeds configured columns')

  const source = positions[sourceIndex]
  if (samePosition(source, destination)) return config
  const targetIndex = positions.findIndex((cell) => samePosition(cell, destination))
  const occupiedRows = positions.map((cell) => cell.row + 1)
  const occupiedColumns = positions.map((cell) => cell.col + 1)

  return {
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
}

export function createGridPreset(
  config: CanvasConfig,
  rows: number,
  columns: number,
): CanvasConfig {
  assertDimensions(rows, columns)
  if (config.slots.length > rows * columns) {
    throw new RangeError('Grid dimensions cannot contain all existing slots')
  }

  return {
    ...config,
    arrangement: 'grid',
    gridRows: rows,
    gridColumns: columns,
    slots: config.slots.map((slot, index) => ({
      ...slot,
      cell: { row: Math.floor(index / columns), col: index % columns },
    })),
  }
}
