import { describe, expect, it } from 'vitest'
import { classifyFrameDirectoryState, filterFrameDirectory, summarizeFrameDirectory, type Frame } from '@/lib/frame-directory'

describe('classifyFrameDirectoryState', () => {
  it('distinguishes local, virtual, pending and checked-in physical frames', () => {
    expect(classifyFrameDirectoryState({
      isLocal: true,
      hasDocument: true,
      hasEnrollment: false,
      checkedIn: false,
      frameKind: null,
    })).toEqual({ type: 'local' })
    expect(classifyFrameDirectoryState({
      isLocal: false,
      hasDocument: true,
      hasEnrollment: false,
      checkedIn: false,
      frameKind: null,
    })).toEqual({ type: 'virtual' })
    expect(classifyFrameDirectoryState({
      isLocal: false,
      hasDocument: true,
      hasEnrollment: true,
      checkedIn: false,
      frameKind: null,
    })).toEqual({ type: 'pending' })
    expect(classifyFrameDirectoryState({
      isLocal: false,
      hasDocument: true,
      hasEnrollment: true,
      checkedIn: true,
      frameKind: null,
    })).toEqual({ type: 'physical' })
  })

  it('counts a home frame without a type as local', () => {
    const base: Frame = {
      id: 'home',
      name: 'Home',
      layoutId: null,
      layoutName: null,
      layouts: [],
      resolutionWidth: 1920,
      resolutionHeight: 1080,
      screenWidthMm: null,
      screenHeightMm: null,
    }
    expect(summarizeFrameDirectory([base])).toMatchObject({ local: 1, virtual: 0 })
    expect(summarizeFrameDirectory([{ ...base, id: 'virtual-1', type: 'virtual' }]))
      .toMatchObject({ local: 0, virtual: 1 })
    expect(filterFrameDirectory([{ ...base, id: 'virtual-1', type: undefined }], 'virtual', '').frames)
      .toHaveLength(1)
  })

  it('marks revoked documents and enrollments without a document for attention', () => {
    expect(classifyFrameDirectoryState({
      isLocal: false,
      hasDocument: true,
      hasEnrollment: false,
      checkedIn: false,
      frameKind: 'revoked',
    })).toEqual({ type: 'virtual', needsAttention: 'revoked' })
    expect(classifyFrameDirectoryState({
      isLocal: false,
      hasDocument: false,
      hasEnrollment: true,
      checkedIn: true,
      frameKind: null,
    })).toEqual({ type: 'physical', needsAttention: 'missing-document' })
  })
})
