// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import {
  DRAWER_SIZE_DEFAULTS,
  EditorDrawer,
  clampDrawerWidth,
  drawerMaxWidthFor,
  drawerMinWidthFor,
  drawerWidthFor,
} from '@/components/editor/editor-drawer'

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn()
  Element.prototype.hasPointerCapture = () => false
  Element.prototype.setPointerCapture = () => {}
  Element.prototype.releasePointerCapture = () => {}
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  document.body.style.userSelect = ''
  document.body.style.cursor = ''
})

describe('EditorDrawer sizing', () => {
  it('maps every preset to its responsive default width and honours custom widths', () => {
    expect(DRAWER_SIZE_DEFAULTS).toEqual({
      compact: '420px',
      medium: '560px',
      large: '720px',
      'extra-large': '960px',
      full: '100%',
    })
    expect(drawerWidthFor({ size: 'compact' })).toBe('420px')
    expect(drawerWidthFor({ size: 'medium' })).toBe('560px')
    expect(drawerWidthFor({ size: 'large' })).toBe('720px')
    expect(drawerWidthFor({ size: 'extra-large' })).toBe('960px')
    expect(drawerWidthFor({ size: 'full' })).toBe('100%')
    expect(drawerWidthFor({ size: 'custom', width: 512 })).toBe('512px')
    expect(drawerWidthFor({ size: 'custom', width: '48rem' })).toBe('48rem')
    expect(drawerWidthFor({ size: 'large', width: 640 })).toBe('640px')
    expect(drawerWidthFor({})).toBe('420px')
  })

  it('resolves minimum and maximum bounds with defaults', () => {
    expect(drawerMinWidthFor({})).toBe('320px')
    expect(drawerMinWidthFor({ minWidth: 480 })).toBe('480px')
    expect(drawerMaxWidthFor({})).toBe('100%')
    expect(drawerMaxWidthFor({ maxWidth: 960 })).toBe('960px')
  })

  it('clamps requested widths to configured bounds and the available container', () => {
    expect(clampDrawerWidth(1200, { minWidth: 320, maxWidth: 960 }, 1400)).toBe(960)
    expect(clampDrawerWidth(200, { minWidth: 320, maxWidth: 960 }, 1400)).toBe(320)
    expect(clampDrawerWidth(900, { minWidth: 320, maxWidth: 960 }, 700)).toBe(700)
    expect(clampDrawerWidth(50, { minWidth: 320, maxWidth: 960 }, 280)).toBe(280)
    expect(clampDrawerWidth(900, { maxWidth: '80%' }, 1000)).toBe(800)
    expect(clampDrawerWidth(500, { minWidth: '50%' }, 1000)).toBe(500)
  })
})

describe('EditorDrawer component', () => {
  it('renders an accessible non-modal dialog with its title, content, and close control', () => {
    const onClose = vi.fn()
    render(
      <EditorDrawer
        id="editor-drawer"
        title="Frame administration"
        open
        onClose={onClose}
        config={{ size: 'medium' }}
      >
        <p>Drawer body</p>
      </EditorDrawer>,
    )

    const dialog = screen.getByRole('dialog', { name: 'Frame administration' })
    expect(dialog.id).toBe('editor-drawer')
    expect(dialog.getAttribute('aria-modal')).toBe('false')
    expect(dialog.className).toContain('editor-drawer')
    expect(dialog.style.getPropertyValue('--drawer-width')).toBe('560px')
    expect(dialog.style.getPropertyValue('--drawer-max-width')).toBe('100%')
    expect(screen.getByText('Drawer body')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Close Frame administration panel' }))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('renders a full-width drawer without a wasted gutter and hides when closed', () => {
    const { rerender } = render(
      <EditorDrawer
        id="editor-drawer"
        title="Frame administration"
        open
        onClose={vi.fn()}
        config={{ size: 'full', minWidth: 720, maxWidth: '100%', resizable: true }}
      >
        <p>Body</p>
      </EditorDrawer>,
    )
    const dialog = document.getElementById('editor-drawer') as HTMLElement
    expect(dialog.style.getPropertyValue('--drawer-width')).toBe('100%')
    expect(dialog.className).toContain('inset-y-0')
    expect(screen.getByRole('separator', { name: 'Resize Frame administration panel' })).toBeTruthy()

    rerender(
      <EditorDrawer
        id="editor-drawer"
        title="Frame administration"
        open={false}
        onClose={vi.fn()}
        config={{ size: 'full' }}
      >
        <p>Body</p>
      </EditorDrawer>,
    )
    expect(dialog.className).toContain('hidden')
    expect(screen.queryByRole('separator')).toBeNull()
  })

  it('supports keyboard resizing inside the configured bounds', () => {
    render(
      <EditorDrawer
        id="resizable-drawer"
        title="Frame administration"
        open
        onClose={vi.fn()}
        config={{ size: 'large', minWidth: 420, maxWidth: 900, resizable: true }}
      >
        <p>Body</p>
      </EditorDrawer>,
    )
    const dialog = document.getElementById('resizable-drawer') as HTMLElement
    const handle = screen.getByRole('separator', { name: 'Resize Frame administration panel' })
    expect(handle.getAttribute('aria-orientation')).toBe('vertical')
    expect(handle.getAttribute('tabindex')).toBe('0')

    fireEvent.keyDown(handle, { key: 'ArrowLeft' })
    expect(dialog.style.getPropertyValue('--drawer-width')).toBe('736px')

    fireEvent.keyDown(handle, { key: 'ArrowLeft', shiftKey: true })
    expect(dialog.style.getPropertyValue('--drawer-width')).toBe('800px')

    fireEvent.keyDown(handle, { key: 'End' })
    expect(dialog.style.getPropertyValue('--drawer-width')).toBe('900px')

    fireEvent.keyDown(handle, { key: 'ArrowRight', shiftKey: true })
    expect(dialog.style.getPropertyValue('--drawer-width')).toBe('836px')

    fireEvent.keyDown(handle, { key: 'Home' })
    expect(dialog.style.getPropertyValue('--drawer-width')).toBe('420px')
  })

  it('resizes by drag while locking text selection, and clamps to the viewport', () => {
    render(
      <EditorDrawer
        id="drag-drawer"
        title="Frame administration"
        open
        onClose={vi.fn()}
        config={{ size: 'large', minWidth: 420, maxWidth: 900, resizable: true }}
      >
        <p>Body</p>
      </EditorDrawer>,
    )
    const dialog = document.getElementById('drag-drawer') as HTMLElement
    vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue({
      width: 720,
      height: 600,
      top: 0,
      left: 100,
      right: 820,
      bottom: 600,
      x: 100,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect)
    const handle = screen.getByRole('separator', { name: 'Resize Frame administration panel' })
    const pointerEvent = (type: string, init: Record<string, unknown>) => {
      const event = new Event(type, { bubbles: true, cancelable: true })
      Object.assign(event, { pointerId: 1, button: 0, pointerType: 'mouse', ...init })
      return event
    }

    fireEvent(handle, pointerEvent('pointerdown', { clientX: 500 }))
    expect(document.body.style.userSelect).toBe('none')

    fireEvent(handle, pointerEvent('pointermove', { clientX: 420 }))
    expect(dialog.style.getPropertyValue('--drawer-width')).toBe('800px')

    fireEvent(handle, pointerEvent('pointermove', { clientX: 100 }))
    expect(dialog.style.getPropertyValue('--drawer-width')).toBe('900px')

    fireEvent(handle, pointerEvent('pointerup', {}))
    expect(document.body.style.userSelect).toBe('')
    expect(document.body.style.cursor).toBe('')
  })

  it('releases the drag selection lock when the drawer closes mid-drag', () => {
    const { rerender } = render(
      <EditorDrawer
        id="close-drag-drawer"
        title="Frame administration"
        open
        onClose={vi.fn()}
        config={{ size: 'large', minWidth: 420, maxWidth: 900, resizable: true }}
      >
        <p>Body</p>
      </EditorDrawer>,
    )
    const handle = screen.getByRole('separator', { name: 'Resize Frame administration panel' })
    const pointerEvent = (type: string, init: Record<string, unknown>) => {
      const event = new Event(type, { bubbles: true, cancelable: true })
      Object.assign(event, { pointerId: 1, button: 0, pointerType: 'mouse', ...init })
      return event
    }

    fireEvent(handle, pointerEvent('pointerdown', { clientX: 500 }))
    expect(document.body.style.userSelect).toBe('none')
    expect(document.body.style.cursor).toBe('col-resize')

    rerender(
      <EditorDrawer
        id="close-drag-drawer"
        title="Frame administration"
        open={false}
        onClose={vi.fn()}
        config={{ size: 'large', minWidth: 420, maxWidth: 900, resizable: true }}
      >
        <p>Body</p>
      </EditorDrawer>,
    )
    expect(document.body.style.userSelect).toBe('')
    expect(document.body.style.cursor).toBe('')
  })

  it('does not persist a desktop width when resizing is attempted on a compact viewport', () => {
    const originalMatchMedia = window.matchMedia
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === '(max-width: 639px)',
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia

    try {
      render(
        <EditorDrawer
          id="compact-drawer"
          title="Frame administration"
          open
          onClose={vi.fn()}
          config={{ size: 'large', minWidth: 240, maxWidth: '100%', resizable: true }}
        >
          <p>Body</p>
        </EditorDrawer>,
      )
      const dialog = document.getElementById('compact-drawer') as HTMLElement
      const handle = screen.getByRole('separator', { name: 'Resize Frame administration panel' })
      expect(dialog.style.getPropertyValue('--drawer-width')).toBe('720px')

      fireEvent.keyDown(handle, { key: 'Home' })
      fireEvent.keyDown(handle, { key: 'ArrowLeft' })
      expect(dialog.style.getPropertyValue('--drawer-width')).toBe('720px')

      const pointerEvent = (type: string, init: Record<string, unknown>) => {
        const event = new Event(type, { bubbles: true, cancelable: true })
        Object.assign(event, { pointerId: 1, button: 0, pointerType: 'touch', ...init })
        return event
      }
      fireEvent(handle, pointerEvent('pointerdown', { clientX: 500 }))
      expect(document.body.style.userSelect).toBe('')
      fireEvent(handle, pointerEvent('pointermove', { clientX: 300 }))
      expect(dialog.style.getPropertyValue('--drawer-width')).toBe('720px')
    } finally {
      window.matchMedia = originalMatchMedia
    }
  })

  it('renders a dismissible overlay only when configured', () => {
    const onClose = vi.fn()
    const { container, rerender } = render(
      <EditorDrawer
        id="overlay-drawer"
        title="Panel"
        open
        onClose={onClose}
        config={{ size: 'compact', showOverlay: true }}
      >
        <p>Body</p>
      </EditorDrawer>,
    )
    const overlay = container.firstElementChild as HTMLElement
    expect(overlay.getAttribute('aria-hidden')).toBe('true')
    fireEvent.click(overlay)
    expect(onClose).toHaveBeenCalledOnce()
    expect(screen.queryByRole('separator')).toBeNull()

    rerender(
      <EditorDrawer
        id="overlay-drawer"
        title="Panel"
        open
        onClose={onClose}
        config={{ size: 'compact', showOverlay: false }}
      >
        <p>Body</p>
      </EditorDrawer>,
    )
    expect((container.firstElementChild as HTMLElement).getAttribute('role')).toBe('dialog')
  })
})
