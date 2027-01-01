// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { mutate } from 'swr'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ConsoleFrameWorkspace } from '@/components/editor/console-frame-workspace'
import type { Frame } from '@/lib/frame-directory'
import type { FrameStore } from '@/lib/types'
import { DEFAULT_SCHEDULE } from '@/lib/schedule'

vi.mock('@/components/editor/workspace/frame-preview', () => ({
  FramePreview: ({ frame, store }: { frame: Frame; store: FrameStore }) => (
    <div data-testid="frame-preview">{frame.id}:{store.activeId ?? 'none'}</div>
  ),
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

const frame: Frame = {
  id: 'missing',
  name: 'Missing display',
  type: 'physical',
  needsAttention: 'missing-document',
  layoutId: null,
  layoutName: null,
  layouts: [],
  resolutionWidth: 1920,
  resolutionHeight: 1080,
  screenWidthMm: null,
  screenHeightMm: null,
}

function renderWorkspace() {
  return render(<ConsoleFrameWorkspace />)
}

afterEach(async () => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  await mutate(() => true, undefined, { revalidate: false })
  vi.unstubAllGlobals()
})

describe('ConsoleFrameWorkspace actions', () => {
  it('restores a missing frame document from the workspace preview', async () => {
    let frames: Frame[] = [frame]
    let restored = false
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url === '/api/frames' && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify(frames), { status: 200 })
      }
      if (url === '/api/frames' && init?.method === 'POST') {
        restored = true
        frames = [{ ...frame, needsAttention: undefined }]
        return new Response(JSON.stringify({ ok: true, id: frame.id }), { status: 201 })
      }
      if (url.startsWith('/api/store?frame=missing')) {
        return restored
          ? new Response(JSON.stringify(store('restored')), { status: 200 })
          : new Response(JSON.stringify({ error: 'Frame not found' }), { status: 404 })
      }
      return new Response(JSON.stringify({ error: 'not mocked' }), { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)

    renderWorkspace()
    fireEvent.click(await screen.findByRole('button', { name: 'Restore frame record' }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/frames', expect.objectContaining({ method: 'POST' }))
    })
    const postCall = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')
    expect(JSON.parse(String(postCall?.[1]?.body))).toMatchObject({
      id: frame.id,
      name: frame.name,
      resolutionWidth: frame.resolutionWidth,
      resolutionHeight: frame.resolutionHeight,
    })
    expect((await screen.findByTestId('frame-preview')).textContent).toBe('missing:restored')
  })

  it('refreshes the selected preview store while Preview stays open', async () => {
    let storeVersion = 'first'
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url === '/api/frames') return new Response(JSON.stringify([frame]), { status: 200 })
      if (url.startsWith('/api/store?frame=missing')) {
        return new Response(JSON.stringify(store(storeVersion)), { status: 200 })
      }
      return new Response(JSON.stringify({ error: 'not mocked' }), { status: 404 })
    })
    const activeFrame: Frame = { ...frame, needsAttention: undefined }
    await mutate('/api/frames', [activeFrame], { revalidate: false })
    await mutate('/api/store?frame=missing', store('first'), { revalidate: false })
    vi.useFakeTimers()
    vi.stubGlobal('fetch', fetchMock)

    renderWorkspace()
    expect(screen.getByTestId('frame-preview').textContent).toBe('missing:first')

    storeVersion = 'second'
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000)
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(screen.getByTestId('frame-preview').textContent).toBe('missing:second')
  })
})
