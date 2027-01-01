import { describe, expect, it } from 'vitest'
import { classifyFrameDirectoryState } from '@/lib/frame-directory'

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
