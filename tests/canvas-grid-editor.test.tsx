// @vitest-environment jsdom

import { useState } from 'react'
import { createEvent, fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CanvasGridEditor } from '@/components/editor/canvas-admin/canvas-grid-editor'
import type { CanvasFrame } from '@/hooks/use-canvas-library'
import type { CanvasConfig } from '@/lib/types'

const frame: CanvasFrame = {
  id: 'frame-a',
  name: 'Lobby display',
  type: 'physical',
  lastSeenAt: new Date().toISOString(),
  screenWidthMm: null,
  screenHeightMm: null,
  inCanvas: null,
}

function makeConfig(overrides: Partial<CanvasConfig> = {}): CanvasConfig {
  return {
    arrangement: 'grid',
    gridRows: 1,
    gridColumns: 1,
    gap: 0,
    align: 'start',
    slots: [{ id: 'slot-a', frameId: null, offset: { x: 0, y: 0 }, scale: 1, cell: { row: 0, col: 0 } }],
    background: '#000000',
    markers: 'identify',
    notifications: 'suppress',
    nightMode: 'inherit',
    maxFps: 30,
    ...overrides,
  }
}

describe('CanvasGridEditor', () => {
  it('applies the selected preset to the configured dimensions', () => {
    const onChange = vi.fn()
    render(<CanvasGridEditor canvasId="wall-a" config={makeConfig()} frames={[frame]} onChange={onChange} />)

    fireEvent.click(screen.getByRole('button', { name: '2×2' }))

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      arrangement: 'grid',
      gridRows: 2,
      gridColumns: 2,
      slots: [expect.objectContaining({ id: 'slot-a', cell: { row: 0, col: 0 } })],
    }))
  })

  it('places a picked-up frame after keyboard grid movement', () => {
    const onChange = vi.fn()
    render(
      <CanvasGridEditor
        canvasId="wall-a"
        config={makeConfig({ gridColumns: 2 })}
        frames={[frame]}
        onChange={onChange}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /^Lobby display/ }))
    const secondCell = screen.getByRole('button', { name: 'Empty slot, row 1, column 2' })
    expect(document.activeElement).toBe(secondCell)
    fireEvent.keyDown(secondCell, { key: 'Enter' })

    const nextConfig = onChange.mock.calls.at(-1)?.[0] as CanvasConfig | undefined
    expect(nextConfig?.slots.some((slot) => slot.frameId === frame.id && slot.cell?.col === 1)).toBe(true)
  })

  it('shows a preview tile and frame details inside each assigned slot', () => {
    const config = makeConfig({
      slots: [{ id: 'slot-a', frameId: frame.id, offset: { x: 0, y: 0 }, scale: 1, cell: { row: 0, col: 0 } }],
    })
    render(<CanvasGridEditor canvasId="wall-a" config={config} frames={[frame]} onChange={vi.fn()} />)

    const slot = screen.getByRole('button', { name: 'Lobby display, physical frame, Online, row 1, column 1' })
    expect(within(slot).getByText('Preview')).toBeTruthy()
    expect(within(slot).getByText('Lobby display')).toBeTruthy()
    expect(within(slot).getByText('physical')).toBeTruthy()
  })

  it('shows the slot capacity owned by the arrangement service', () => {
    render(
      <CanvasGridEditor
        canvasId="wall-a"
        config={makeConfig({ gridColumns: 2, slots: [] })}
        frames={[frame]}
        onChange={vi.fn()}
      />,
    )
    expect(screen.getByText('0 of 32 slots')).toBeTruthy()
  })

  it('swaps occupied slots when a frame is dropped onto another cell', () => {
    const onChange = vi.fn()
    const secondFrame: CanvasFrame = {
      ...frame,
      id: 'frame-b',
      name: 'Cafe display',
      inCanvas: { canvasId: 'wall-a', name: 'Current wall', state: 'live' },
    }
    const current = makeConfig({
      gridColumns: 2,
      slots: [
        { id: 'slot-a', frameId: frame.id, offset: { x: 0, y: 0 }, scale: 1, cell: { row: 0, col: 0 } },
        { id: 'slot-b', frameId: secondFrame.id, offset: { x: 0, y: 0 }, scale: 1, cell: { row: 0, col: 1 } },
      ],
    })
    const dataTransfer = { getData: () => frame.id }
    render(<CanvasGridEditor canvasId="wall-a" config={current} frames={[frame, secondFrame]} onChange={onChange} />)

    fireEvent.drop(
      screen.getByRole('button', { name: 'Cafe display, physical frame, Online, row 1, column 2' }),
      { dataTransfer },
    )

    const nextConfig = onChange.mock.calls.at(-1)?.[0] as CanvasConfig | undefined
    expect(nextConfig?.slots.map(({ id, frameId, cell }) => [id, frameId, cell])).toEqual([
      ['slot-a', frame.id, { row: 0, col: 1 }],
      ['slot-b', secondFrame.id, { row: 0, col: 0 }],
    ])
  })

  it('shows stale physical and virtual frames as not connected', () => {
    const stalePhysical: CanvasFrame = {
      ...frame,
      lastSeenAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    }
    const staleVirtual: CanvasFrame = {
      ...frame,
      id: 'virtual-old',
      name: 'Old virtual',
      type: 'virtual',
      lastSeenAt: new Date(Date.now() - 2 * 60 * 1000).toISOString(),
    }
    const config = makeConfig({
      gridColumns: 2,
      slots: [
        { id: 'slot-a', frameId: stalePhysical.id, offset: { x: 0, y: 0 }, scale: 1, cell: { row: 0, col: 0 } },
        { id: 'slot-b', frameId: staleVirtual.id, offset: { x: 0, y: 0 }, scale: 1, cell: { row: 0, col: 1 } },
      ],
    })
    render(<CanvasGridEditor canvasId="wall-a" config={config} frames={[stalePhysical, staleVirtual]} onChange={vi.fn()} />)

    expect(screen.getByRole('button', { name: 'Lobby display, physical frame, Not connected, row 1, column 1' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Old virtual, virtual frame, Not connected, row 1, column 2' })).toBeTruthy()
  })

  it('accepts multi-digit row values without resetting on the first digit', () => {
    const onChange = vi.fn()
    const config = makeConfig({
      gridRows: 2,
      gridColumns: 2,
      slots: [{ id: 'slot-a', frameId: null, offset: { x: 0, y: 0 }, scale: 1, cell: { row: 1, col: 0 } }],
    })
    render(<CanvasGridEditor canvasId="wall-a" config={config} frames={[frame]} onChange={onChange} />)
    const rowsInput = screen.getByLabelText('Rows') as HTMLInputElement

    fireEvent.change(rowsInput, { target: { value: '1' } })
    expect(rowsInput.value).toBe('1')
    expect(onChange).not.toHaveBeenCalled()

    fireEvent.change(rowsInput, { target: { value: '12' } })
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ gridRows: 12, gridColumns: 2 }))
  })

  it('keeps a keyboard entry cell after shrinking the grid below the focused cell', () => {
    function Harness() {
      const [config, setConfig] = useState(makeConfig({
        gridRows: 2,
        gridColumns: 2,
        slots: [{ id: 'slot-a', frameId: null, offset: { x: 0, y: 0 }, scale: 1, cell: { row: 0, col: 0 } }],
      }))
      return <CanvasGridEditor canvasId="wall-a" config={config} frames={[frame]} onChange={setConfig} />
    }
    render(<Harness />)

    const lastCell = screen.getByRole('button', { name: 'Empty slot, row 2, column 2' })
    fireEvent.focus(lastCell)
    expect(lastCell.tabIndex).toBe(0)

    fireEvent.change(screen.getByLabelText('Rows'), { target: { value: '1' } })

    const remaining = screen.getByRole('button', { name: 'Empty slot, row 1, column 2' })
    expect(remaining.tabIndex).toBe(0)
    expect(screen.getAllByRole('button').filter((button) => button.tabIndex === 0 && button.getAttribute('aria-label')?.startsWith('Empty slot'))).toHaveLength(1)
  })

  it('resets the focused cell when a preset removes its row', () => {
    function Harness() {
      const [config, setConfig] = useState(makeConfig({
        gridRows: 2,
        gridColumns: 2,
        slots: [{ id: 'slot-a', frameId: null, offset: { x: 0, y: 0 }, scale: 1, cell: { row: 0, col: 0 } }],
      }))
      return <CanvasGridEditor canvasId="wall-a" config={config} frames={[frame]} onChange={setConfig} />
    }
    render(<Harness />)

    const lastCell = screen.getByRole('button', { name: 'Empty slot, row 2, column 2' })
    fireEvent.focus(lastCell)
    expect(lastCell.tabIndex).toBe(0)

    fireEvent.click(screen.getByRole('button', { name: '1×1' }))

    const remaining = screen.getByRole('button', { name: 'Empty slot, row 1, column 1' })
    expect(remaining.tabIndex).toBe(0)
  })

  it('offers an explicit reflow action for legacy grids over 16 rows', () => {
    const onChange = vi.fn()
    const config = makeConfig({
      gridRows: undefined,
      gridColumns: 1,
      slots: Array.from({ length: 17 }, (_, index) => ({
        id: `slot-${index}`,
        frameId: null,
        offset: { x: 0, y: 0 },
        scale: 1,
      })),
    })
    render(<CanvasGridEditor canvasId="wall-a" config={config} frames={[frame]} onChange={onChange} />)

    expect(screen.getByRole('alert').textContent).toContain('17 × 1')
    fireEvent.click(screen.getByRole('button', { name: 'Reflow grid' }))
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      gridRows: 9,
      gridColumns: 2,
      slots: expect.arrayContaining([expect.objectContaining({ id: 'slot-16', cell: { row: 8, col: 0 } })]),
    }))
  })

  it('prevents Escape from closing the drawer while cancelling placement', () => {
    const config = makeConfig({
      slots: [{ id: 'slot-a', frameId: frame.id, offset: { x: 0, y: 0 }, scale: 1, cell: { row: 0, col: 0 } }],
    })
    render(<CanvasGridEditor canvasId="wall-a" config={config} frames={[frame]} onChange={vi.fn()} />)

    const cell = screen.getByRole('button', { name: /^Lobby display/ })
    fireEvent.keyDown(cell, { key: ' ' })
    const escape = createEvent.keyDown(cell, { key: 'Escape' })
    fireEvent(cell, escape)

    expect(escape.defaultPrevented).toBe(true)
    expect(screen.getByText('Frame placement cancelled.')).toBeTruthy()
  })

  it('clears frame placement when the selected wall changes', () => {
    const config = makeConfig({ gridRows: 1, gridColumns: 2, slots: [] })
    const { rerender } = render(
      <CanvasGridEditor canvasId="wall-a" config={config} frames={[frame]} onChange={vi.fn()} />,
    )

    fireEvent.click(screen.getByRole('button', { name: /^Lobby display/ }))
    expect(screen.queryAllByText('Place frame here').length).toBeGreaterThan(0)

    rerender(<CanvasGridEditor canvasId="wall-b" config={config} frames={[frame]} onChange={vi.fn()} />)
    expect(screen.queryByText('Place frame here')).toBeNull()
  })

  it('disables frames owned by another live or scheduled wall', () => {
    const ownedFrame = {
      ...frame,
      inCanvas: { canvasId: 'wall-b', name: 'Other wall', state: 'live' as const },
    }
    render(
      <CanvasGridEditor
        canvasId="wall-a"
        config={makeConfig()}
        frames={[ownedFrame]}
        onChange={vi.fn()}
      />,
    )

    expect(screen.getByText('live on Other wall')).toBeTruthy()
    expect(screen.getByRole('button', { name: /^Lobby display/ }).hasAttribute('disabled')).toBe(true)
  })
})
