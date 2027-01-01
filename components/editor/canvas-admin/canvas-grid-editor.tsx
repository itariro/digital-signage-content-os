'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { MonitorPlay } from 'lucide-react'
import { nanoid } from 'nanoid'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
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
  MAX_GRID_DIMENSION,
  type GridPosition,
} from '@/lib/canvas/arrangement'
import { resolveGridCells } from '@/lib/canvas/geometry'
import { classifyConnectionState } from '@/lib/console/telemetry-types'
import { DISPLAY_PRESENCE_FRESH_MS, isPresenceFresh } from '@/lib/presence'
import type { CanvasConfig } from '@/lib/types'
import type { CanvasFrame } from '@/hooks/use-canvas-library'
import { ConsolePanel } from '../frame-admin/console-panel'

type CanvasGridEditorProps = {
  canvasId: string
  config: CanvasConfig
  frames: CanvasFrame[]
  onChange: (config: CanvasConfig) => void
}

type Cell = GridPosition

const PRESETS = [
  { rows: 1, columns: 1 },
  { rows: 2, columns: 2 },
  { rows: 1, columns: 4 },
  { rows: 2, columns: 4 },
]

const TYPE_STYLE: Record<CanvasFrame['type'], string> = {
  physical: 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300',
  virtual: 'border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300',
}

function keyOf(cell: Cell): string {
  return `${cell.row}:${cell.col}`
}

function sameCell(left: Cell, right: Cell): boolean {
  return left.row === right.row && left.col === right.col
}

function frameState(frame: CanvasFrame, canvasId: string, nowMs: number): string {
  if (frame.inCanvas && frame.inCanvas.canvasId !== canvasId) {
    return `${frame.inCanvas.state} on ${frame.inCanvas.name}`
  }
  if (!frame.lastSeenAt) return 'Not connected'
  if (frame.type === 'virtual') {
    return isPresenceFresh(frame.lastSeenAt, nowMs, DISPLAY_PRESENCE_FRESH_MS) ? 'Online' : 'Not connected'
  }
  return classifyConnectionState(frame.lastSeenAt, nowMs) === 'online' ? 'Online' : 'Not connected'
}

function typeBadge(frame: CanvasFrame) {
  return (
    <span className={`rounded border px-1.5 py-0.5 text-[10px] font-medium capitalize ${TYPE_STYLE[frame.type]}`}>
      {frame.type}
    </span>
  )
}

export function CanvasGridEditor({ canvasId, config, frames, onChange }: CanvasGridEditorProps) {
  const resolvedCells = useMemo(
    () => resolveGridCells(config, config.slots.length),
    [config],
  )
  const gridSize = useMemo(() => gridDimensions(config), [config])
  const rows = gridSize.rows
  const columns = gridSize.columns
  const needsReflow = useMemo(() => gridNeedsReflow(config), [config])
  const slotsByCell = useMemo(
    () => new Map(resolvedCells.map((cell, index) => [keyOf(cell), config.slots[index]])),
    [config.slots, resolvedCells],
  )
  const framesById = useMemo(() => new Map(frames.map((frame) => [frame.id, frame])), [frames])
  const assignedIds = useMemo(
    () => new Set(config.slots.map((slot) => slot.frameId).filter((id): id is string => Boolean(id))),
    [config.slots],
  )
  const availableFrames = frames.filter((frame) => !assignedIds.has(frame.id))
  const nowMs = Date.now()
  const [pickedFrameId, setPickedFrameId] = useState<string | null>(null)
  const [focusedCell, setFocusedCell] = useState<Cell>({ row: 0, col: 0 })
  const [dropCell, setDropCell] = useState<Cell | null>(null)
  const [message, setMessage] = useState('')
  const [rowInput, setRowInput] = useState(String(rows))
  const [columnInput, setColumnInput] = useState(String(columns))
  const cellButtons = useRef(new Map<string, HTMLButtonElement>())
  const focusGridAfterPick = useRef(false)

  const visibleFocusedCell: Cell = {
    row: Math.min(focusedCell.row, Math.max(0, rows - 1)),
    col: Math.min(focusedCell.col, Math.max(0, columns - 1)),
  }

  useEffect(() => {
    setPickedFrameId(null)
    setDropCell(null)
    setMessage('')
    setFocusedCell({ row: 0, col: 0 })
  }, [canvasId])

  useEffect(() => {
    if (visibleFocusedCell.row === focusedCell.row && visibleFocusedCell.col === focusedCell.col) return
    setFocusedCell(visibleFocusedCell)
  }, [visibleFocusedCell.row, visibleFocusedCell.col, focusedCell.row, focusedCell.col])

  useEffect(() => {
    setRowInput(String(rows))
  }, [rows])

  useEffect(() => {
    setColumnInput(String(columns))
  }, [columns])

  useEffect(() => {
    if (!focusGridAfterPick.current) return
    focusGridAfterPick.current = false
    cellButtons.current.get(keyOf(visibleFocusedCell))?.focus()
  }, [focusedCell, pickedFrameId, visibleFocusedCell.row, visibleFocusedCell.col])

  function focusCell(cell: Cell) {
    focusGridAfterPick.current = true
    setFocusedCell(cell)
  }

  function firstOpenCell(): Cell {
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < columns; col++) {
        if (!slotsByCell.has(keyOf({ row, col }))) return { row, col }
      }
    }
    return { row: 0, col: 0 }
  }

  function chooseFrame(frameId: string | null, focusGrid: boolean) {
    setMessage('')
    setPickedFrameId(frameId)
    if (frameId && focusGrid) focusCell(firstOpenCell())
  }

  function assignFrameToCell(frameId: string, destination: Cell) {
    const frame = framesById.get(frameId)
    if (!frame) {
      setMessage('That frame is no longer available. Refresh the video wall library and try again.')
      return
    }
    if (frame.inCanvas && frame.inCanvas.canvasId !== canvasId) {
      setMessage(`${frame.name} is already ${frame.inCanvas.state} on ${frame.inCanvas.name}.`)
      return
    }

    const sourceSlot = config.slots.find((slot) => slot.frameId === frameId)
    if (sourceSlot) {
      const result = moveCanvasSlot(config, sourceSlot.id, destination)
      if (!result.ok) {
        setMessage(result.error)
        return
      }
      onChange(result.config)
      setPickedFrameId(null)
      setMessage(`${frame.name} moved to row ${destination.row + 1}, column ${destination.col + 1}.`)
      return
    }

    const target = slotsByCell.get(keyOf(destination))
    if (target) {
      const result = replaceCanvasSlotFrame(config, target.id, frameId)
      if (!result.ok) {
        setMessage(result.error)
        return
      }
      onChange(result.config)
    } else {
      const result = addCanvasSlot(
        config,
        {
          id: nanoid(8),
          frameId,
          offset: { x: 0, y: 0 },
          scale: 1,
        },
        destination,
      )
      if (!result.ok) {
        setMessage(result.error)
        return
      }
      onChange(result.config)
    }
    setPickedFrameId(null)
    setMessage(`${frame.name} assigned to row ${destination.row + 1}, column ${destination.col + 1}.`)
  }

  function updateDimensions(nextRows: number, nextColumns: number, showError: boolean): boolean {
    const result = resizeCanvasGrid(config, nextRows, nextColumns)
    if (!result.ok) {
      if (showError) setMessage(result.error)
      return false
    }
    setMessage('')
    onChange(result.config)
    return true
  }

  function onRowInputChange(value: string) {
    setRowInput(value)
    if (value.trim() === '') return
    updateDimensions(Number(value), columns, false)
  }

  function onColumnInputChange(value: string) {
    setColumnInput(value)
    if (value.trim() === '') return
    updateDimensions(rows, Number(value), false)
  }

  function commitRowInput() {
    const parsed = Number(rowInput)
    if (parsed === rows) {
      setMessage('')
      setRowInput(String(rows))
      return
    }
    if (!updateDimensions(parsed, columns, true)) setRowInput(String(rows))
  }

  function commitColumnInput() {
    const parsed = Number(columnInput)
    if (parsed === columns) {
      setMessage('')
      setColumnInput(String(columns))
      return
    }
    if (!updateDimensions(rows, parsed, true)) setColumnInput(String(columns))
  }

  function selectPreset(nextRows: number, nextColumns: number) {
    setMessage('')
    const result = createGridPreset(config, nextRows, nextColumns)
    if (!result.ok) {
      setMessage(result.error)
      return
    }
    onChange(result.config)
  }

  function reflowGrid() {
    const result = reflowCanvasGrid(config)
    if (!result.ok) {
      setMessage(result.error)
      return
    }
    onChange(result.config)
    setMessage(`Reflowed the grid to ${result.config.gridRows} × ${result.config.gridColumns}.`)
  }

  function moveFocus(cell: Cell, rowDelta: number, columnDelta: number, hasPickedFrame: boolean) {
    const next = { row: cell.row + rowDelta, col: cell.col + columnDelta }
    if (next.row < 0 || next.row >= rows || next.col < 0 || next.col >= columns) return false
    setMessage(hasPickedFrame
      ? `Target row ${next.row + 1}, column ${next.col + 1}. Press Enter to place the frame.`
      : '')
    focusCell(next)
    return true
  }

  function onCellKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, cell: Cell) {
    const hasPickedFrame = Boolean(pickedFrameId)
    const moves: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    }
    const movement = moves[event.key]
    if (movement) {
      if (moveFocus(cell, movement[0], movement[1], hasPickedFrame)) event.preventDefault()
      return
    }

    if (event.key === 'Escape' && pickedFrameId) {
      event.preventDefault()
      setMessage('Frame placement cancelled.')
      setPickedFrameId(null)
      return
    }

    if (event.key === 'Enter' && pickedFrameId) {
      event.preventDefault()
      assignFrameToCell(pickedFrameId, cell)
      return
    }

    if ((event.key === ' ' || event.key === 'Enter') && !pickedFrameId) {
      const slot = slotsByCell.get(keyOf(cell))
      if (!slot?.frameId) return
      event.preventDefault()
      setPickedFrameId(slot.frameId)
      setMessage(`Picked up ${framesById.get(slot.frameId)?.name ?? 'frame'}. Use arrow keys to move, Enter to place, or Escape to cancel.`)
    }
  }

  function dropOnCell(event: React.DragEvent<HTMLButtonElement>, cell: Cell) {
    event.preventDefault()
    setDropCell(null)
    const frameId = event.dataTransfer.getData('text/plain')
    if (frameId) assignFrameToCell(frameId, cell)
  }

  return (
    <ConsolePanel
      title="Grid arrangement"
      subtitle="Arrange physical and virtual frames in a flexible video-wall grid"
      meta={<span className="text-[11px] tabular-nums text-muted-foreground">{rows} × {columns}</span>}
    >
      <div className="flex flex-col gap-4 p-4">
        <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[6rem_6rem_minmax(0,1fr)]">
          <Field className="w-24 gap-1.5">
            <FieldLabel htmlFor="canvas-grid-rows">Rows</FieldLabel>
            <Input
              id="canvas-grid-rows"
              type="number"
              min={1}
              max={MAX_GRID_DIMENSION}
              value={rowInput}
              onChange={(event) => onRowInputChange(event.currentTarget.value)}
              onBlur={commitRowInput}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur()
              }}
              className="h-9 font-mono text-xs tabular-nums"
            />
          </Field>
          <Field className="w-24 gap-1.5">
            <FieldLabel htmlFor="canvas-grid-columns">Columns</FieldLabel>
            <Input
              id="canvas-grid-columns"
              type="number"
              min={1}
              max={MAX_GRID_DIMENSION}
              value={columnInput}
              onChange={(event) => onColumnInputChange(event.currentTarget.value)}
              onBlur={commitColumnInput}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur()
              }}
              className="h-9 font-mono text-xs tabular-nums"
            />
          </Field>
          <div className="col-span-2 flex min-w-0 flex-wrap gap-1.5 sm:col-span-1" role="group" aria-label="Video wall grid presets">
            {PRESETS.map(({ rows: presetRows, columns: presetColumns }) => {
              const label = `${presetRows}×${presetColumns}`
              return (
                <button
                  key={label}
                  type="button"
                  disabled={!createGridPreset(config, presetRows, presetColumns).ok}
                  aria-pressed={rows === presetRows && columns === presetColumns}
                  onClick={() => selectPreset(presetRows, presetColumns)}
                  className="min-h-9 rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {label}
                </button>
              )
            })}
          </div>
        </div>

        {needsReflow ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            <span>
              This legacy grid uses {rows} × {columns}, above the {MAX_GRID_DIMENSION}-row or {MAX_GRID_DIMENSION}-column limit. Reflow it to keep every slot editable.
            </span>
            <button
              type="button"
              onClick={reflowGrid}
              className="min-h-9 rounded-md border border-destructive/40 bg-background px-3 text-xs font-medium text-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              Reflow grid
            </button>
          </div>
        ) : null}

        <div className="grid gap-3 @xl:grid-cols-[minmax(0,1fr)_minmax(15rem,0.8fr)]">
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-foreground">Grid slots</h3>
              <span className="text-[11px] text-muted-foreground">
                {config.slots.length} of {maxCanvasSlots(config)} slots
              </span>
            </div>
            <div
              role="region"
              aria-label="Scrollable video wall arrangement"
              tabIndex={0}
              className="overflow-auto overscroll-contain rounded-lg border border-border bg-muted/20 p-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <div
                role="grid"
                aria-label="Video wall frame slots"
                aria-rowcount={rows}
                aria-colcount={columns}
                className="flex w-max min-w-full flex-col gap-2"
              >
                {Array.from({ length: rows }, (_, row) => (
                  <div
                    key={row}
                    role="row"
                    className="grid w-max min-w-full gap-2"
                    style={{ gridTemplateColumns: `repeat(${columns}, minmax(7rem, 1fr))` }}
                  >
                    {Array.from({ length: columns }, (_, col) => {
                      const cell = { row, col }
                      const slot = slotsByCell.get(keyOf(cell))
                      const frame = slot?.frameId ? framesById.get(slot.frameId) : null
                      const foreignOwner = frame?.inCanvas && frame.inCanvas.canvasId !== canvasId
                      const cellIsDropTarget = dropCell !== null && sameCell(dropCell, cell)
                      const accessibleName = frame
                        ? `${frame.name}, ${frame.type} frame, ${frameState(frame, canvasId, nowMs)}, row ${row + 1}, column ${col + 1}`
                        : `Empty slot, row ${row + 1}, column ${col + 1}`
                      return (
                        <div key={keyOf(cell)} role="gridcell" aria-rowindex={row + 1} aria-colindex={col + 1}>
                          <button
                            ref={(element) => {
                              if (element) cellButtons.current.set(keyOf(cell), element)
                              else cellButtons.current.delete(keyOf(cell))
                            }}
                            type="button"
                            tabIndex={sameCell(visibleFocusedCell, cell) ? 0 : -1}
                            aria-label={accessibleName}
                            draggable={Boolean(frame && !foreignOwner)}
                            onFocus={() => setFocusedCell(cell)}
                            onKeyDown={(event) => onCellKeyDown(event, cell)}
                            onClick={() => {
                              setFocusedCell(cell)
                              if (pickedFrameId) assignFrameToCell(pickedFrameId, cell)
                              else if (slot?.frameId) chooseFrame(slot.frameId, false)
                            }}
                            onDragStart={(event) => {
                              if (!slot?.frameId || foreignOwner) {
                                event.preventDefault()
                                return
                              }
                              event.dataTransfer.setData('text/plain', slot.frameId)
                              event.dataTransfer.effectAllowed = 'move'
                            }}
                            onDragOver={(event) => {
                              event.preventDefault()
                              setDropCell(cell)
                            }}
                            onDragLeave={() => setDropCell(null)}
                            onDrop={(event) => dropOnCell(event, cell)}
                            className={`flex min-h-32 min-w-28 flex-col items-start justify-start gap-1.5 rounded-md border p-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                              cellIsDropTarget
                                ? 'border-primary bg-primary/10'
                                : pickedFrameId
                                  ? 'border-primary/50 bg-primary/5'
                                  : 'border-border bg-card hover:border-primary/50'
                            }`}
                          >
                            <span className="relative flex aspect-video w-full flex-col items-center justify-center gap-0.5 overflow-hidden rounded-md border border-border bg-muted text-muted-foreground">
                              <span className="absolute left-1 top-1 rounded bg-background/90 px-1 font-mono text-[9px] tabular-nums">
                                R{row + 1} · C{col + 1}
                              </span>
                              <MonitorPlay className="size-4" aria-hidden />
                              <span className="text-[9px] font-medium">Preview</span>
                            </span>
                            {frame ? (
                              <span className="flex w-full min-w-0 flex-col items-start gap-1">
                                <span className="w-full truncate text-[11px] font-medium text-foreground">{frame.name}</span>
                                <span className="flex w-full flex-wrap items-center gap-1">
                                  {typeBadge(frame)}
                                  <span className="truncate text-[10px] text-muted-foreground">{frameState(frame, canvasId, nowMs)}</span>
                                </span>
                              </span>
                            ) : (
                              <span className="w-full truncate text-[11px] text-muted-foreground">
                                {pickedFrameId ? 'Place frame here' : 'Empty slot'}
                              </span>
                            )}
                          </button>
                        </div>
                      )
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="flex min-w-0 flex-col gap-2">
            <h3 className="text-xs font-semibold text-foreground">Available frames</h3>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Choose a frame, then select a slot. Drag a frame to place it, or use Space/Enter and the arrow keys.
            </p>
            <Select
              items={[
                { value: 'none', label: 'Choose a frame to place' },
                ...frames.map((frame) => ({
                  value: frame.id,
                  label: `${frame.name} · ${frame.type}${frame.inCanvas && frame.inCanvas.canvasId !== canvasId ? ` · ${frame.inCanvas.state} on ${frame.inCanvas.name}` : ''}`,
                })),
              ]}
              value={pickedFrameId ?? 'none'}
              onValueChange={(next) => chooseFrame(next === null || next === 'none' ? null : String(next), false)}
            >
              <SelectTrigger aria-label="Select frame to place" className="h-9 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false}>
                <SelectGroup>
                  <SelectItem value="none">Choose a frame to place</SelectItem>
                  {frames.map((frame) => (
                    <SelectItem
                      key={frame.id}
                      value={frame.id}
                      disabled={Boolean(frame.inCanvas && frame.inCanvas.canvasId !== canvasId)}
                    >
                      {frame.name} · {frame.type}
                      {frame.inCanvas && frame.inCanvas.canvasId !== canvasId
                        ? ` · ${frame.inCanvas.state} on ${frame.inCanvas.name}`
                        : ''}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
            <ul className="max-h-72 space-y-1 overflow-y-auto overscroll-contain rounded-lg border border-border p-2">
              {availableFrames.length === 0 ? (
                <li className="p-2 text-xs text-muted-foreground">All available frames are assigned to this wall.</li>
              ) : availableFrames.map((frame) => {
                const locked = Boolean(frame.inCanvas && frame.inCanvas.canvasId !== canvasId)
                return (
                  <li key={frame.id}>
                    <button
                      type="button"
                      disabled={locked}
                      aria-pressed={pickedFrameId === frame.id}
                      draggable={!locked}
                      onClick={() => chooseFrame(frame.id, true)}
                      onDragStart={(event) => {
                        if (locked) {
                          event.preventDefault()
                          return
                        }
                        event.dataTransfer.setData('text/plain', frame.id)
                        event.dataTransfer.effectAllowed = 'move'
                      }}
                      className="flex min-h-11 w-full items-center justify-between gap-2 rounded-md px-2 text-left hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50 aria-pressed:bg-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      <span className="flex min-w-0 flex-col items-start gap-1">
                        <span className="max-w-full truncate text-xs font-medium text-foreground">{frame.name}</span>
                        <span className="flex flex-wrap items-center gap-1">
                          {typeBadge(frame)}
                          <span className="text-[10px] text-muted-foreground">{frameState(frame, canvasId, nowMs)}</span>
                        </span>
                      </span>
                      {pickedFrameId === frame.id && <span className="shrink-0 text-[10px] text-primary">Selected</span>}
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        </div>

        <p className="min-h-5 text-[11px] text-muted-foreground" aria-live="polite" aria-atomic="true">
          {message || (pickedFrameId
            ? `Picked up ${framesById.get(pickedFrameId)?.name ?? 'frame'}. Move to a slot and press Enter to place, or Escape to cancel.`
            : '')}
        </p>
      </div>
    </ConsolePanel>
  )
}
