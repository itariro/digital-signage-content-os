// @vitest-environment jsdom

import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CanvasGridEditor } from '@/components/editor/canvas-admin/canvas-grid-editor'
import type { CanvasFrame } from '@/hooks/use-canvas-library'
import type { CanvasConfig } from '@/lib/types'

const frame: CanvasFrame = {
  id: 'frame-a',
  name: 'Lobby display',
  type: 'physical',
  lastSeenAt: '2027-01-01T12:00:00.000Z',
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
