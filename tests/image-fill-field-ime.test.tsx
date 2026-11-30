// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ImageFillField } from '@/components/editor/controls'
import type { ImageFillDef } from '@/lib/types'

const image: ImageFillDef = { url: '/initial.png', fit: 'cover', scale: 100, position: 50 }

function renderUrlField() {
  const onChange = vi.fn()
  const onCommit = vi.fn()
  render(<ImageFillField image={image} onChange={onChange} onCommit={onCommit} />)
  fireEvent.click(screen.getByText('URL'))
  const input = screen.getByLabelText('Image URL')
  return { input, onChange, onCommit }
}

afterEach(() => cleanup())

describe('ImageFillField URL Enter handling', () => {
  it('ignores Enter while an IME composition is active', () => {
    const { input, onChange, onCommit } = renderUrlField()

    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter', isComposing: true })

    expect(onCommit).not.toHaveBeenCalled()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('ignores Safari keyCode 229 during composition', () => {
    const { input, onChange, onCommit } = renderUrlField()

    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter', keyCode: 229 })

    expect(onCommit).not.toHaveBeenCalled()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('applies the URL on an ordinary Enter press', () => {
    const { input, onChange, onCommit } = renderUrlField()

    fireEvent.change(input, { target: { value: 'https://example.com/photo.png' } })
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter', keyCode: 13 })

    expect(onCommit).toHaveBeenCalledOnce()
    expect(onChange).toHaveBeenCalledWith({ ...image, url: 'https://example.com/photo.png' })
  })
})
