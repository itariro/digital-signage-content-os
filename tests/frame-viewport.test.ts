import { describe, expect, it } from 'vitest'
import { resolveFrameViewport } from '@/lib/frame-viewport'

describe('resolveFrameViewport', () => {
  it('fits portrait content into a portrait viewport', () => {
    expect(resolveFrameViewport(768, 1024)).toEqual({
      landscape: false,
      scale: 1024 / 1920,
      width: 576,
      height: 1024,
    })
  })

  it('fits rotated landscape content into a landscape viewport', () => {
    expect(resolveFrameViewport(1024, 768)).toEqual({
      landscape: true,
      scale: 1024 / 1920,
      width: 1024,
      height: 576,
    })
  })

  it('fits an explicit portrait orientation inside a landscape box', () => {
    expect(resolveFrameViewport(1024, 768, false)).toEqual({
      landscape: false,
      scale: 768 / 1920,
      width: 432,
      height: 768,
    })
  })
})
