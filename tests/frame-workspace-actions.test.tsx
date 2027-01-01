// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SWRConfig, mutate } from 'swr'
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
  return render(
    <SWRConfig value={{ dedupingInterval: 0 }}>
      <ConsoleFrameWorkspace />
    </SWRConfig>,
  )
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

  it('refreshes the directory even when the restored store cannot be fetched', async () => {
    let frames: Frame[] = [frame]
    let framesGets = 0
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url === '/api/frames' && (!init?.method || init.method === 'GET')) {
        framesGets += 1
        return new Response(JSON.stringify(frames), { status: 200 })
      }
      if (url === '/api/frames' && init?.method === 'POST') {
        frames = [{ ...frame, needsAttention: undefined }]
        return new Response(JSON.stringify({ ok: true, id: frame.id }), { status: 201 })
      }
      if (url.startsWith('/api/store?frame=missing')) {
        return new Response(JSON.stringify({ error: 'Frame not found' }), { status: 404 })
      }
      return new Response(JSON.stringify({ error: 'not mocked' }), { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)

    renderWorkspace()
    fireEvent.click(await screen.findByRole('button', { name: 'Restore frame record' }))

    await waitFor(() => expect(framesGets).toBeGreaterThanOrEqual(2))
    expect(screen.queryByRole('button', { name: 'Restore frame record' })).toBeNull()
    expect(screen.getByText("Could not load this frame's preview.")).toBeTruthy()
  })

  it('refreshes the selected preview store while Preview stays open', async () => {
    const activeFrame: Frame = { ...frame, needsAttention: undefined }
    let storeVersion = 'first'
    let storeFetches = 0
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url === '/api/frames') return new Response(JSON.stringify([activeFrame]), { status: 200 })
      if (url.startsWith('/api/store?frame=missing')) {
        storeFetches += 1
        return new Response(JSON.stringify(store(storeVersion)), { status: 200 })
      }
      return new Response(JSON.stringify({ error: 'not mocked' }), { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)
    const scheduled: { delay: number; run: () => void }[] = []
    const realSetTimeout = globalThis.setTimeout
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
      if (typeof timeout === 'number' && timeout >= 15_000) {
        scheduled.push({
          delay: timeout,
          run: () => {
            if (typeof handler === 'function') handler(...args)
          },
        })
        return 0 as unknown as ReturnType<typeof setTimeout>
      }
      return realSetTimeout(handler, timeout, ...args)
    }) as typeof setTimeout)

    renderWorkspace()
    expect((await screen.findByTestId('frame-preview')).textContent).toBe('missing:first')
    await waitFor(() => expect(storeFetches).toBeGreaterThanOrEqual(1))
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    const before = storeFetches
    expect(scheduled.some((entry) => entry.delay === 15_000)).toBe(true)

    storeVersion = 'second'
    await act(async () => {
      for (const entry of [...scheduled]) entry.run()
      await Promise.resolve()
    })

    await waitFor(() => expect(screen.getByTestId('frame-preview').textContent).toBe('missing:second'))
    expect(storeFetches).toBeGreaterThan(before)
  })
})
