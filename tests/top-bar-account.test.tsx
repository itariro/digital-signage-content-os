// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TopBar } from '@/components/editor/top-bar'

afterEach(cleanup)

describe('TopBar account control', () => {
  it('shows a disabled account affordance when sign-in is unavailable', () => {
    render(
      <TopBar
        workspaceMode
        dirty={false}
        saving={false}
        onSave={vi.fn()}
        onPreview={vi.fn()}
        currentFrameId="frame-a"
        onSelectFrame={vi.fn(() => true)}
      />,
    )

    expect((screen.getByRole('button', { name: 'Account (sign-in unavailable)' }) as HTMLButtonElement).disabled).toBe(true)
  })
})
