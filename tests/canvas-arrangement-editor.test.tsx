// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ArrangementEditor } from '@/components/editor/canvas-admin/arrangement-editor'
import { DEFAULT_SCHEDULE } from '@/lib/schedule'
import type { CanvasConfig, FrameStore, Layout } from '@/lib/types'

vi.mock('@/components/editor/canvas-admin/wall-preview', () => ({
  WallPreview: () => null,
}))

vi.mock('@/components/editor/canvas-admin/canvas-extras-panel', () => ({
  CanvasExtrasPanel: () => null,
}))

afterEach(cleanup)

function makeLayout(config: CanvasConfig): Layout {
  return {
    id: 'wall-1',
    name: 'Wall',
    kind: 'canvas',
    widgets: [],
    canvas: config,
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
    settings: {
      resolution: '1080x1920',
      background: '',
      dim: 0,
      locationName: '',
      lat: 0,
      lon: 0,
      units: 'metric',
      snap: true,
      gridSize: 20,
      albumId: null,
    },
  }
}

function makeStore(layout: Layout): FrameStore {
  return {
    activeId: null,
    layouts: [layout],
    presets: [],
    customFonts: [],
    schedule: DEFAULT_SCHEDULE,
    albums: [],
    experiences: { enabled: false, rules: [], settings: { schoolHolidays: [] } },
  }
}

function makeConfig(overrides: Partial<CanvasConfig> = {}): CanvasConfig {
  return {
    arrangement: 'grid',
    gridColumns: 2,
    gap: 0,
    align: 'start',
    slots: [],
    background: '#000000',
    markers: 'identify',
    notifications: 'suppress',
    nightMode: 'inherit',
    maxFps: 30,
    ...overrides,
  }
}

describe('ArrangementEditor', () => {
  it('uses every resolved cell row when adding an empty slot to a legacy grid', () => {
    const layout = makeLayout(makeConfig({
      gridRows: undefined,
      slots: [
        { id: 'slot-a', frameId: null, offset: { x: 0, y: 0 }, scale: 1, cell: { row: 3, col: 0 } },
      ],
    }))
    const onChange = vi.fn()
    render(
      <ArrangementEditor
        layout={layout}
        store={makeStore(layout)}
        frames={[]}
        dirty={false}
        onChange={onChange}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Empty slot' }))

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      canvas: expect.objectContaining({
        gridRows: 4,
        slots: expect.arrayContaining([
          expect.objectContaining({ id: 'slot-a', cell: { row: 3, col: 0 } }),
          expect.objectContaining({ cell: { row: 0, col: 0 } }),
        ]),
      }),
    }))
  })

  it('switches an empty canvas to grid mode without throwing', () => {
    const layout = makeLayout(makeConfig({
      arrangement: 'row',
      gridColumns: undefined,
      gridRows: undefined,
      slots: [],
    }))
    const onChange = vi.fn()
    render(
      <ArrangementEditor
        layout={layout}
        store={makeStore(layout)}
        frames={[]}
        dirty={false}
        onChange={onChange}
      />,
    )

    fireEvent.click(screen.getByRole('combobox', { name: 'Arrangement' }))
    const grid = screen.getByRole('option', { name: 'Grid' })
    fireEvent.pointerDown(grid)
    fireEvent.click(grid)

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      canvas: expect.objectContaining({
        arrangement: 'grid',
        gridRows: 1,
        gridColumns: 1,
        slots: [],
      }),
    }))
  })
})
