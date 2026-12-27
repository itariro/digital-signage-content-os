import { describe, expect, it } from 'vitest'
import { isInstanceList } from '@/components/editor/frame-admin/frames-tab'

const frame = {
  identifier: 'frame-1',
  name: 'Frame 1',
  updatedAt: '2026-12-27T18:54:22.000Z',
  revision: 3,
  screenWidthMm: 344,
  screenHeightMm: 193,
}

describe('FramesTab instance list validation', () => {
  it('accepts frame summaries with optional screen dimensions', () => {
    expect(isInstanceList({
      instances: [{
        id: 'frame-1',
        createdAt: '2026-12-27T18:53:21.000Z',
        lastSeenAt: '2026-12-27T19:03:20.000Z',
        frame,
      }],
    })).toBe(true)
  })

  it('accepts frame summaries without screen dimensions', () => {
    const { screenWidthMm: _w, screenHeightMm: _h, ...base } = frame
    expect(isInstanceList({
      instances: [{ id: 'frame-1', createdAt: null, lastSeenAt: null, frame: base }],
    })).toBe(true)
  })

  it('still rejects unknown keys and malformed instances', () => {
    expect(isInstanceList({
      instances: [{ id: 'frame-1', createdAt: null, lastSeenAt: null, frame: { ...frame, extra: true } }],
    })).toBe(false)
    expect(isInstanceList({ instances: [{ id: 1 }] })).toBe(false)
  })
})
