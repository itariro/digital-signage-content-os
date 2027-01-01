// @vitest-environment jsdom

import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useEditor } from '@/hooks/use-editor'
import { DEFAULT_SETTINGS } from '@/lib/store'
import type { Layout } from '@/lib/types'

function makeLayout(id: string, name: string): Layout {
  return {
    id,
    name,
    widgets: [],
    settings: DEFAULT_SETTINGS,
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
  }
}

describe('useEditor revision', () => {
  it('keeps a monotonic revision across edits and layout loads', () => {
    const { result } = renderHook(() => useEditor(makeLayout('l1', 'One')))
    const initial = result.current.revision

    act(() => result.current.rename('Edited once'))
    const afterEdit = result.current.revision
    expect(afterEdit).toBeGreaterThan(initial)

    act(() => result.current.load(makeLayout('l2', 'Two')))
    const afterLoad = result.current.revision
    expect(afterLoad).toBeGreaterThan(afterEdit)
    expect(result.current.revision).not.toBe(afterEdit)

    act(() => result.current.rename('Edited again'))
    expect(result.current.revision).toBeGreaterThan(afterLoad)
  })
})
