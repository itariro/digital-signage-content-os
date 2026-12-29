// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { FrameOutputStatus } from '@/components/editor/frame-output-status'
import type { FrameOutputSummary, LocalFrameEnrollmentSummary } from '@/lib/frame-output'

const NOW = Date.parse('2026-12-29T12:00:00.000Z')

const enrollment: LocalFrameEnrollmentSummary = {
  instanceId: 'frame-abc',
  endpointOrigin: 'https://console.example.com',
  paired: true,
  syncEnabled: true,
  lastSyncAt: '2026-12-29T11:58:00.000Z',
  lastError: null,
  running: false,
}

function output(overrides: Partial<FrameOutputSummary> = {}): FrameOutputSummary {
  return {
    mode: 'local',
    layoutId: 'l1',
    layoutName: 'Morning',
    albumName: 'Favourite places',
    canvasId: null,
    canvasName: null,
    canvasRevision: null,
    slotId: null,
    marker: null,
    count: null,
    effectiveAt: null,
    releaseAt: null,
    identifyUntil: null,
    preRoll: false,
    ...overrides,
  }
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('FrameOutputStatus', () => {
  it('shows enrollment and local layout output', () => {
    render(<FrameOutputStatus enrollment={enrollment} output={output()} nowMs={NOW} />)
    expect(screen.getByText(/Enrolled as frame-abc at console.example.com/)).toBeTruthy()
    expect(screen.getByText(/Synced 2m ago/)).toBeTruthy()
    expect(screen.getByText('Screen: local layout Morning, album Favourite places')).toBeTruthy()
  })

  it('shows live canvas output and the local edit toggle', () => {
    const onToggle = vi.fn()
    render(
      <FrameOutputStatus
        enrollment={enrollment}
        output={output({ mode: 'canvas', canvasName: 'Wall', albumName: 'Sync Check', marker: 2, count: 3 })}
        nowMs={NOW}
        liveOutputActive
        onToggleLocalEditor={onToggle}
      />,
    )
    expect(screen.getByText('Screen: canvas Wall, album Sync Check, slot 2 of 3')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Edit local layout' }))
    expect(onToggle).toHaveBeenCalledOnce()
  })

  it('shows scheduled countdown and identify state', () => {
    const { rerender } = render(
      <FrameOutputStatus
        enrollment={enrollment}
        output={output({ mode: 'scheduled', canvasName: 'Wall', albumName: 'Sync Check', effectiveAt: NOW + 42_000 })}
        nowMs={NOW}
      />,
    )
    expect(screen.getByText(/Canvas Wall starts in 42s; screen still shows Morning/)).toBeTruthy()
    rerender(
      <FrameOutputStatus
        enrollment={enrollment}
        output={output({ mode: 'scheduled', preRoll: true, canvasName: 'Wall', marker: 2, count: 3, effectiveAt: NOW + 42_000 })}
        nowMs={NOW}
      />,
    )
    expect(screen.getByText('Canvas Wall starts in 42s; screen shows canvas background, slot 2 of 3')).toBeTruthy()
    rerender(
      <FrameOutputStatus
        enrollment={enrollment}
        output={output({ mode: 'identify', canvasName: 'Wall', marker: 2, count: 3 })}
        nowMs={NOW}
      />,
    )
    expect(screen.getByText('Identifying canvas Wall, slot 2 of 3')).toBeTruthy()
  })

  it('uses the synced canvas clock for countdowns while sync age stays on local wall time', () => {
    render(
      <FrameOutputStatus
        enrollment={{ ...enrollment, lastSyncAt: new Date(NOW - 120_000).toISOString() }}
        output={output({
          mode: 'scheduled',
          canvasName: 'Wall',
          effectiveAt: NOW + 102_000,
        })}
        nowMs={NOW}
        canvasNowMs={NOW + 60_000}
      />,
    )
    expect(screen.getByText(/Canvas Wall starts in 42s/)).toBeTruthy()
    expect(screen.getByText(/Synced 2m ago/)).toBeTruthy()
  })

  it('shows a sync error before unpaired status', () => {
    render(
      <FrameOutputStatus
        enrollment={{ ...enrollment, paired: false, lastError: 'Sync rejected (401)' }}
        output={output()}
        nowMs={NOW}
      />,
    )
    expect(screen.getByText(/Sync rejected \(401\)/)).toBeTruthy()
    expect(screen.queryByText(/Sync not configured/)).toBeNull()
  })

  it('renders nothing for local output without enrollment or canvas activity', () => {
    const { container } = render(<FrameOutputStatus enrollment={null} output={output()} nowMs={NOW} />)
    expect(container.firstChild).toBeNull()
  })

  it('keeps canvas output visible without enrollment', () => {
    render(
      <FrameOutputStatus
        enrollment={null}
        output={output({ mode: 'canvas', canvasName: 'Wall', albumName: 'Sync Check', marker: 2, count: 3 })}
        nowMs={NOW}
      />,
    )
    expect(screen.getByText('Screen: canvas Wall, album Sync Check, slot 2 of 3')).toBeTruthy()
  })

  it('shows paused sync, errors, and unconfirmed canvas state', () => {
    const { rerender } = render(
      <FrameOutputStatus
        enrollment={{ ...enrollment, syncEnabled: false }}
        output={output()}
        nowMs={NOW}
        canvasError="Request failed"
      />,
    )
    expect(screen.getByText(/Sync paused/)).toBeTruthy()
    expect(screen.getByText(/Unable to confirm live output/)).toBeTruthy()
    rerender(<FrameOutputStatus enrollment={null} output={null} nowMs={NOW} loading />)
    expect(screen.getByText(/Checking live output/)).toBeTruthy()
  })
})
