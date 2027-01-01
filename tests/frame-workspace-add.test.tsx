// @vitest-environment jsdom

import { useState } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FrameAddMenu } from '@/components/editor/workspace/frame-add-menu'
import { FrameFormDialog, emptyFrameForm, type FrameFormState } from '@/components/editor/frame-form-dialog'

afterEach(cleanup)

describe('FrameAddMenu', () => {
  it('keeps search separate from the add menu', () => {
    const onQuery = vi.fn()
    const onCreateVirtual = vi.fn()
    render(
      <FrameAddMenu
        query=""
        onQuery={onQuery}
        onCreateVirtual={onCreateVirtual}
        onEnrollPhysical={vi.fn()}
        onCreateWall={vi.fn()}
      />,
    )

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search frames' }), { target: { value: 'lobby' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Add virtual frame' }))

    expect(onQuery).toHaveBeenCalledWith('lobby')
    expect(onCreateVirtual).toHaveBeenCalledOnce()
  })

  it('routes menu choices to enrollment and Canvas management', () => {
    const onCreateVirtual = vi.fn()
    const onEnrollPhysical = vi.fn()
    const onCreateWall = vi.fn()
    render(
      <FrameAddMenu
        query=""
        onQuery={vi.fn()}
        onCreateVirtual={onCreateVirtual}
        onEnrollPhysical={onEnrollPhysical}
        onCreateWall={onCreateWall}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Enroll physical frame' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Create video wall' }))

    expect(onEnrollPhysical).toHaveBeenCalledOnce()
    expect(onCreateWall).toHaveBeenCalledOnce()
    expect(onCreateVirtual).not.toHaveBeenCalled()
  })
})

describe('FrameFormDialog', () => {
  it('labels frame details and locks the identifier when editing', () => {
    render(
      <FrameFormDialog
        open
        value={{ ...emptyFrameForm(), id: 'lobby', name: 'Lobby' }}
        existingFrame
        message=""
        busy={false}
        onOpenChange={vi.fn()}
        onChange={vi.fn()}
        onSave={vi.fn()}
      />,
    )

    expect(screen.getByLabelText('Name')).toBeTruthy()
    expect((screen.getByLabelText('Frame ID') as HTMLInputElement).disabled).toBe(true)
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy()
  })

  it('selects standard resolution presets and applies portrait orientation', () => {
    const onChange = vi.fn()
    const initial = emptyFrameForm()
    const { rerender } = render(
      <FrameFormDialog
        open
        value={initial}
        existingFrame={false}
        message=""
        busy={false}
        onOpenChange={vi.fn()}
        onChange={onChange}
        onSave={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: '4K 3840 × 2160' }))
    const landscape = onChange.mock.calls.at(-1)?.[0]
    expect(landscape).toEqual(expect.objectContaining({ resolutionWidth: '3840', resolutionHeight: '2160' }))

    rerender(
      <FrameFormDialog
        open
        value={landscape}
        existingFrame={false}
        message=""
        busy={false}
        onOpenChange={vi.fn()}
        onChange={onChange}
        onSave={vi.fn()}
      />,
    )
    fireEvent.click(screen.getByRole('combobox', { name: 'Orientation' }))
    const standardPortrait = screen.getByRole('option', { name: 'Portrait' })
    fireEvent.pointerDown(standardPortrait)
    fireEvent.click(standardPortrait)

    expect(onChange.mock.calls.at(-1)?.[0]).toEqual(
      expect.objectContaining({ resolutionWidth: '2160', resolutionHeight: '3840' }),
    )
  })

  it('offers editable custom width and height fields from any preset', () => {
    function Harness({ initial, existing }: { initial: FrameFormState; existing: boolean }) {
      const [value, setValue] = useState(initial)
      return (
        <FrameFormDialog
          open
          value={value}
          existingFrame={existing}
          message=""
          busy={false}
          onOpenChange={vi.fn()}
          onChange={setValue}
          onSave={vi.fn()}
        />
      )
    }

    render(<Harness initial={emptyFrameForm()} existing={false} />)
    expect(screen.queryByLabelText('Width (px)')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Custom 1920 × 1080' }))
    expect(screen.getByLabelText('Width (px)')).toBeTruthy()
    expect(screen.getByLabelText('Height (px)')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Width (px)'), { target: { value: '1366' } })
    fireEvent.change(screen.getByLabelText('Height (px)'), { target: { value: '768' } })
    expect((screen.getByLabelText('Width (px)') as HTMLInputElement).value).toBe('1366')
    expect((screen.getByLabelText('Height (px)') as HTMLInputElement).value).toBe('768')

    fireEvent.click(screen.getByRole('combobox', { name: 'Orientation' }))
    const customPortrait = screen.getByRole('option', { name: 'Portrait' })
    fireEvent.pointerDown(customPortrait)
    fireEvent.click(customPortrait)

    expect((screen.getByLabelText('Width (px)') as HTMLInputElement).value).toBe('768')
    expect((screen.getByLabelText('Height (px)') as HTMLInputElement).value).toBe('1366')
  })

  it('opens an existing custom resolution with editable dimensions', () => {
    render(
      <FrameFormDialog
        open
        value={{ ...emptyFrameForm(), resolutionWidth: '1366', resolutionHeight: '768' }}
        existingFrame
        message=""
        busy={false}
        onOpenChange={vi.fn()}
        onChange={vi.fn()}
        onSave={vi.fn()}
      />,
    )

    expect((screen.getByLabelText('Width (px)') as HTMLInputElement).value).toBe('1366')
    expect((screen.getByLabelText('Height (px)') as HTMLInputElement).value).toBe('768')
  })
})
