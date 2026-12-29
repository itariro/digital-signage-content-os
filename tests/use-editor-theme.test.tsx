// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useEditorTheme } from '@/hooks/use-editor-theme'

function Probe() {
  return <span data-testid="theme">{useEditorTheme()}</span>
}

function mockSystemPreference(dark: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: dark,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia
}

beforeEach(() => {
  document.documentElement.className = ''
  mockSystemPreference(false)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('useEditorTheme', () => {
  it('follows the root light and dark classes when they change', async () => {
    document.documentElement.classList.add('light')
    render(<Probe />)
    expect(screen.getByTestId('theme').textContent).toBe('light')

    await act(async () => {
      document.documentElement.classList.remove('light')
      document.documentElement.classList.add('dark')
      await Promise.resolve()
    })
    expect(screen.getByTestId('theme').textContent).toBe('dark')
  })

  it('falls back to the system preference when no class is set', () => {
    mockSystemPreference(true)
    render(<Probe />)
    expect(screen.getByTestId('theme').textContent).toBe('dark')
  })
})
