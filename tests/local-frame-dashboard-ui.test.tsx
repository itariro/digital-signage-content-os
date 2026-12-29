// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { FrameAdminPanel } from '@/components/editor/frame-admin-panel'
import type { FleetFrameSummary, InstanceDashboardData } from '@/lib/console/telemetry-types'

function fleetFrame(): FleetFrameSummary {
  return {
    id: 'local-1', name: 'This frame', connectionState: 'online',
    lastSeenAt: new Date().toISOString(), createdAt: new Date().toISOString(), revision: 4,
    resolutionWidth: 1080, resolutionHeight: 1920,
    appStatus: 'healthy', systemStatus: 'healthy', appVersion: '0.11.0',
    updateAvailable: false, latestVersion: null, uptimeSeconds: 120,
    cpuUsagePct: 12, memoryUsagePct: 40, storageUsagePct: 55,
  }
}

function dashboardData(): InstanceDashboardData {
  return {
    instance: { id: 'local-1', createdAt: new Date().toISOString(), lastSeenAt: new Date().toISOString(), connectionState: 'online' },
    frame: {
      identifier: 'home', name: 'Home frame', revision: 4, updatedAt: new Date().toISOString(),
      resolutionWidth: 1080, resolutionHeight: 1920, screenWidthMm: null, screenHeightMm: null,
    },
    telemetry: {
      reportedAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      uptimeSeconds: 120, appUptimeSeconds: 60, appStatus: 'healthy', systemStatus: 'healthy',
      cpuUsagePct: 12, memoryUsedBytes: 800, memoryTotalBytes: 2000,
      storageUsedBytes: 3000, storageTotalBytes: 6000,
      appVersion: '0.11.0', syncStatus: 'success', syncConflictCount: 0,
      updateAvailable: false, latestVersion: null, details: {},
    },
    canvas: null,
    openConflictsCount: 0,
    recentCommands: [],
  }
}

async function flush() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(0)
  })
}

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn()
  Element.prototype.hasPointerCapture = () => false
  Element.prototype.setPointerCapture = () => {}
  Element.prototype.releasePointerCapture = () => {}
})

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('local frame dashboard reuse', () => {
  it('shows one "This frame" frame and uses local endpoints', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/admin/frame/fleet') return Response.json({ frames: [fleetFrame()] })
      if (url === '/api/admin/frame/status') return Response.json(dashboardData())
      if (url === '/api/admin/frame/actions') return Response.json({ command: { id: 'c1' } })
      return Response.json({})
    })
    globalThis.fetch = fetchMock as typeof fetch

    render(<FrameAdminPanel local />)
    await flush()

    expect(screen.getAllByRole('heading', { name: 'This frame' }).length).toBeGreaterThan(0)
    expect(screen.queryByRole('heading', { name: 'Enrolled Frames' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Frame administration tools' })).toBeNull()
    expect(fetchMock.mock.calls.some(([input]) => String(input) === '/api/admin/frame/fleet')).toBe(true)
    expect(fetchMock.mock.calls.some(([input]) => String(input) === '/api/admin/frame/status')).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: /Sync Now/i }))
    await flush()
    expect(fetchMock.mock.calls.some(([input]) => String(input) === '/api/admin/frame/actions')).toBe(true)
    const actionCall = fetchMock.mock.calls.find(([input]) => String(input) === '/api/admin/frame/actions')
    expect(JSON.parse(String(actionCall?.[1]?.body ?? '{}'))).toMatchObject({ action: 'sync_now' })
  })
})
