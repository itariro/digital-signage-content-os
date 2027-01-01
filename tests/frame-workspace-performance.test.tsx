// @vitest-environment jsdom

import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Frame } from '@/lib/frame-directory'
import { FramePerformance } from '@/components/editor/workspace/frame-performance'

vi.mock('@/components/editor/frame-admin/dashboard-tab', () => ({
  DashboardTab: ({ instanceId, mode }: { instanceId: string; mode?: string }) => (
    <div data-testid="dashboard" data-instance-id={instanceId} data-mode={mode ?? 'console'} />
  ),
}))

function makeFrame(id: string, type: Frame['type']): Frame {
  return {
    id,
    name: id,
    type,
    layoutId: null,
    layoutName: null,
    layouts: [],
    timezone: 'UTC',
    resolutionWidth: 1920,
    resolutionHeight: 1080,
    screenWidthMm: null,
    screenHeightMm: null,
  }
}

describe('FramePerformance', () => {
  it('uses the enrolled-frame dashboard for physical frames', () => {
    render(<FramePerformance frame={makeFrame('physical-1', 'physical')} />)

    expect(screen.getByTestId('dashboard').getAttribute('data-instance-id')).toBe('physical-1')
    expect(screen.getByTestId('dashboard').getAttribute('data-mode')).toBe('console')
  })

  it('remounts the dashboard when the selected physical frame changes', () => {
    const { rerender } = render(<FramePerformance frame={makeFrame('physical-1', 'physical')} />)
    const first = screen.getByTestId('dashboard')
    rerender(<FramePerformance frame={makeFrame('physical-2', 'physical')} />)
    const second = screen.getByTestId('dashboard')
    expect(second).not.toBe(first)
    expect(second.getAttribute('data-instance-id')).toBe('physical-2')
  })

  it('explains that local browser displays do not report console telemetry', () => {
    render(<FramePerformance frame={makeFrame('home', 'local')} />)

    expect(screen.getByText('Local browser displays do not report device telemetry through the console.')).toBeTruthy()
    expect(screen.queryByTestId('dashboard')).toBeNull()
  })

  it('explains why virtual frames have no device telemetry', () => {
    render(<FramePerformance frame={makeFrame('virtual-1', 'virtual')} />)

    expect(screen.getByText('Virtual frames do not report device telemetry.')).toBeTruthy()
    expect(screen.queryByTestId('dashboard')).toBeNull()
  })

  it('explains that pending physical frames have not checked in yet', () => {
    render(<FramePerformance frame={makeFrame('pending-1', 'pending')} />)

    expect(screen.getByText('Performance metrics appear after this physical frame checks in.')).toBeTruthy()
    expect(screen.queryByTestId('dashboard')).toBeNull()
  })
})
