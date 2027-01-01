// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConsoleApp } from '@/components/editor/console-app'
import type { FrameStore } from '@/lib/types'
import { DEFAULT_SCHEDULE } from '@/lib/schedule'
import type { ConsoleView } from '@/lib/console/view'

const editorMock = vi.hoisted(() => ({
  dirty: null as null | ((dirty: boolean, version: number) => void),
  navigate: null as null | ((view: ConsoleView) => void),
}))

vi.mock('@/components/editor/editor', () => ({
  Editor: (props: {
    frameId?: string
    initialStore: FrameStore
    onDirtyChange?: (dirty: boolean, version: number) => void
    onNavigate?: (view: ConsoleView) => void
  }) => {
    editorMock.dirty = props.onDirtyChange ?? null
    editorMock.navigate = props.onNavigate ?? null
    return <div data-testid="editor">{props.frameId ?? 'home'}:{props.initialStore.activeId ?? 'none'}</div>
  },
}))

const store = (activeId: string): FrameStore => ({
  activeId,
  layouts: [],
  presets: [],
  customFonts: [],
  schedule: DEFAULT_SCHEDULE,
  albums: [],
  experiences: { enabled: false, rules: [], settings: { schoolHolidays: [] } },
})

beforeEach(() => {
  window.history.replaceState({ __muralConsoleIndex: 1 }, '', '/?frame=b')
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  editorMock.dirty = null
  editorMock.navigate = null
  window.history.replaceState(null, '', '/')
})

describe('ConsoleApp navigation', () => {
  it('asks for fresh consent when the draft changes while a frame loads', async () => {
    let resolveLoad!: (response: Response) => void
    const loadPromise = new Promise<Response>((resolve) => { resolveLoad = resolve })
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url === '/api/store?frame=c') return loadPromise
      return Promise.resolve(new Response(JSON.stringify({ error: 'not mocked' }), { status: 404 }))
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<ConsoleApp initialStore={store('b')} initialView={{ frameId: 'b' }} canManageFrames={false} clerkEnabled={false} />)
    act(() => editorMock.navigate?.({ frameId: 'c' }))
    expect(fetchMock).toHaveBeenCalledWith('/api/store?frame=c', expect.objectContaining({
      headers: expect.objectContaining({ 'x-mural-operator-request': '1' }),
    }))

    act(() => editorMock.dirty?.(true, 1))
    await act(async () => {
      resolveLoad(new Response(JSON.stringify(store('c')), { status: 200 }))
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(screen.getByTestId('editor').textContent).toBe('b:b')
    expect(screen.getByRole('alertdialog', { name: 'Discard unsaved changes?' })).toBeTruthy()
    expect(screen.getByText(/changed while the next frame was loading/i)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByTestId('editor').textContent).toBe('b:b')
    expect(window.location.search).toBe('?frame=b')
  })

  it('bases a pushed history index on the current browser entry during a pending Back load', async () => {
    let resolveBack!: (response: Response) => void
    const backPromise = new Promise<Response>((resolve) => { resolveBack = resolve })
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url === '/api/store?frame=b') return backPromise
      if (url === '/api/store?frame=d') {
        return Promise.resolve(new Response(JSON.stringify(store('d')), { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({ error: 'not mocked' }), { status: 404 }))
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<ConsoleApp initialStore={store('c')} initialView={{ frameId: 'c' }} canManageFrames={false} clerkEnabled={false} />)
    window.history.replaceState({ __muralConsoleIndex: 1 }, '', '/?frame=b')
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'))
    })

    act(() => editorMock.navigate?.({ frameId: 'd' }))
    await waitFor(() => expect(screen.getByTestId('editor').textContent).toBe('d:d'))
    expect(window.history.state.__muralConsoleIndex).toBe(2)

    resolveBack(new Response(JSON.stringify(store('b')), { status: 200 }))
  })

  it('restores the history entry instead of pushing when a Back navigation is cancelled', () => {
    const goSpy = vi.spyOn(window.history, 'go').mockImplementation(() => {})
    const pushSpy = vi.spyOn(window.history, 'pushState')
    vi.stubGlobal('fetch', vi.fn())

    render(<ConsoleApp initialStore={store('b')} initialView={{ frameId: 'b' }} canManageFrames={false} clerkEnabled={false} />)
    act(() => editorMock.dirty?.(true, 1))
    pushSpy.mockClear()

    window.history.replaceState({ __muralConsoleIndex: 0 }, '', '/?frame=a')
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'))
    })

    expect(screen.getByRole('alertdialog', { name: 'Discard unsaved changes?' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(goSpy).toHaveBeenCalledWith(1)
    expect(pushSpy).not.toHaveBeenCalled()
  })

  it('restores the history entry instead of pushing when a Back load fails', async () => {
    const goSpy = vi.spyOn(window.history, 'go').mockImplementation(() => {})
    const pushSpy = vi.spyOn(window.history, 'pushState')
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url === '/api/store?frame=a') return new Response(JSON.stringify({ error: 'failed' }), { status: 500 })
      return new Response(JSON.stringify({ error: 'not mocked' }), { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<ConsoleApp initialStore={store('b')} initialView={{ frameId: 'b' }} canManageFrames={false} clerkEnabled={false} />)
    pushSpy.mockClear()

    window.history.replaceState({ __muralConsoleIndex: 0 }, '', '/?frame=a')
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'))
    })

    await waitFor(() => expect(goSpy).toHaveBeenCalledWith(1))
    expect(pushSpy).not.toHaveBeenCalled()
    expect(screen.getByTestId('editor').textContent).toBe('b:b')
  })
})
