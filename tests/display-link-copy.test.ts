// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { copyDisplayLink } from '@/lib/display-link'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function mockLinkFetch() {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ displayUrl: '/frame/frame-a' }))))
}

describe('copyDisplayLink', () => {
  it('returns the copied URL after writing through ClipboardItem', async () => {
    mockLinkFetch()
    const write = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(window.navigator, 'clipboard', {
      value: { write, writeText: vi.fn() },
      configurable: true,
    })
    vi.stubGlobal('ClipboardItem', class {
      constructor(public items: Record<string, Promise<Blob>>) {}
    })

    const result = await copyDisplayLink('frame-a')

    expect(write).toHaveBeenCalledOnce()
    expect(result).toEqual({
      ok: true,
      url: new URL('/frame/frame-a', window.location.origin).toString(),
    })
  })

  it('returns the manual URL when the clipboard write fails', async () => {
    mockLinkFetch()
    vi.stubGlobal('ClipboardItem', undefined)
    Object.defineProperty(window.navigator, 'clipboard', {
      value: { writeText: vi.fn().mockRejectedValue(new Error('blocked')) },
      configurable: true,
    })

    const result = await copyDisplayLink('frame-a')

    expect(result).toEqual({
      ok: false,
      error: 'Could not copy the frame URL',
      url: new URL('/frame/frame-a', window.location.origin).toString(),
    })
  })
})
