// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FrameDirectoryPane, type FrameGroup } from '@/components/editor/workspace/frame-directory-pane'
import type { Frame } from '@/lib/frame-directory'

afterEach(cleanup)

const frame = (id: string, type: Frame['type']): Frame => ({
  id,
  name: `${id} display`,
  type,
  layoutId: null,
  layoutName: null,
  layouts: [],
  resolutionWidth: 1920,
  resolutionHeight: 1080,
  screenWidthMm: null,
  screenHeightMm: null,
})

describe('FrameDirectoryPane', () => {
  it('shows selectable preview cards with type labels and type colors', () => {
    const physical = frame('physical-1', 'physical')
    const virtual = frame('virtual-1', 'virtual')
    const groups: FrameGroup[] = [{ key: 'standalone', title: 'Frames', state: null, frames: [physical, virtual] }]
    const onSelect = vi.fn()

    render(
      <FrameDirectoryPane
        groups={groups}
        selectedId="physical-1"
        query=""
        filter="all"
        listRef={null}
        onQuery={vi.fn()}
        onFilter={vi.fn()}
        onSelect={onSelect}
        onOpenEditor={vi.fn()}
        onOpenCanvas={vi.fn()}
        onCreateVirtual={vi.fn()}
        onEnrollPhysical={vi.fn()}
        onCreateWall={vi.fn()}
        onScroll={vi.fn()}
      />,
    )

    expect(screen.getByRole('button', { name: /^Select physical-1 display,/ }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText('physical-1 · 1920 × 1080')).toBeTruthy()
    expect(screen.getAllByRole('listitem')[0].querySelector('[data-slot="item-media"]')).toBeTruthy()
    const physicalBadge = screen.getAllByText('Physical').find((element) => element.getAttribute('data-slot') === 'badge')
    const virtualBadge = screen.getAllByText('Virtual').find((element) => element.getAttribute('data-slot') === 'badge')
    expect(physicalBadge?.className).toContain('text-sky-')
    expect(virtualBadge?.className).toContain('text-violet-')
    fireEvent.click(screen.getByRole('button', { name: /^Select virtual-1 display,/ }))
    expect(onSelect).toHaveBeenCalledWith('virtual-1')
  })

  it('opens Canvas management from the directory categories', () => {
    const onOpenCanvas = vi.fn()
    render(
      <FrameDirectoryPane
        groups={[]}
        selectedId={null}
        query=""
        filter="all"
        listRef={null}
        onQuery={vi.fn()}
        onFilter={vi.fn()}
        onSelect={vi.fn()}
        onOpenEditor={vi.fn()}
        onOpenCanvas={onOpenCanvas}
        onCreateVirtual={vi.fn()}
        onEnrollPhysical={vi.fn()}
        onCreateWall={vi.fn()}
        onScroll={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Canvas' }))
    expect(onOpenCanvas).toHaveBeenCalledOnce()
  })
})
