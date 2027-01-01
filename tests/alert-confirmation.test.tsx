// @vitest-environment jsdom

import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useAlertConfirmation } from '@/components/ui/use-alert-confirmation'

function ConfirmationHarness({
  onConfirm,
  onCancel,
}: {
  onConfirm: () => void
  onCancel: () => void
}) {
  const { requestConfirmation, confirmationDialog } = useAlertConfirmation()

  return (
    <>
      <button
        type="button"
        onClick={() => requestConfirmation({
          title: 'Delete this item?',
          description: 'This action cannot be undone.',
          confirmLabel: 'Delete item',
          destructive: true,
          onConfirm,
          onCancel,
        })}
      >
        Request confirmation
      </button>
      {confirmationDialog}
    </>
  )
}

describe('useAlertConfirmation', () => {
  it('runs the destructive action only after confirmation', () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    render(<ConfirmationHarness onConfirm={onConfirm} onCancel={onCancel} />)

    fireEvent.click(screen.getByRole('button', { name: 'Request confirmation' }))

    const dialog = screen.getByRole('alertdialog', { name: 'Delete this item?' })
    expect(dialog.textContent).toContain('This action cannot be undone.')
    fireEvent.click(screen.getByRole('button', { name: 'Delete item' }))

    expect(onConfirm).toHaveBeenCalledOnce()
    expect(onCancel).not.toHaveBeenCalled()
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('runs the cancel callback without confirming the action', () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    render(<ConfirmationHarness onConfirm={onConfirm} onCancel={onCancel} />)

    fireEvent.click(screen.getByRole('button', { name: 'Request confirmation' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(onConfirm).not.toHaveBeenCalled()
    expect(onCancel).toHaveBeenCalledOnce()
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })
})
