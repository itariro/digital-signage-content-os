// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { FrameAdminDashboard } from '@/components/editor/frame-admin/frame-admin-dashboard'
import { TechnicalMetadata, buildMetadataEntries } from '@/components/editor/frame-admin/technical-metadata'
import { Sparkline, appendSample, emptyMetricHistory, MAX_HISTORY_SAMPLES } from '@/components/editor/frame-admin/sparkline'
import { formatBytes, formatPercent, formatUptime } from '@/components/editor/frame-admin/format'
import type { FleetFrameSummary, InstanceDashboardData } from '@/lib/console/telemetry-types'

function fleetFrame(overrides: Partial<FleetFrameSummary> = {}): FleetFrameSummary {
  return {
    id: 'frame-1',
    name: 'oculus-01',
    connectionState: 'online',
    lastSeenAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    revision: 2,
    resolutionWidth: 1920,
    resolutionHeight: 1080,
    appStatus: 'healthy',
    systemStatus: 'healthy',
    appVersion: '0.11.0',
    updateAvailable: false,
    latestVersion: null,
    uptimeSeconds: 7200,
    cpuUsagePct: 12.5,
    memoryUsagePct: 40,
    storageUsagePct: 55,
    ...overrides,
  }
}

function dashboardData(overrides: Partial<InstanceDashboardData> = {}): InstanceDashboardData {
  return {
    instance: {
      id: 'frame-1',
      createdAt: new Date().toISOString(),
      lastSeenAt: new Date().toISOString(),
      connectionState: 'online',
    },
    frame: {
      identifier: 'frame-1',
      name: 'oculus-01',
      revision: 2,
      updatedAt: new Date().toISOString(),
      resolutionWidth: 1920,
      resolutionHeight: 1080,
      screenWidthMm: null,
      screenHeightMm: null,
    },
    telemetry: {
      reportedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      uptimeSeconds: 7200,
      appUptimeSeconds: 3600,
      appStatus: 'healthy',
      systemStatus: 'healthy',
      cpuUsagePct: 12.5,
      loadAvg1m: 0.4,
      loadAvg5m: 0.35,
      loadAvg15m: 0.3,
      cpuCores: 4,
      memoryUsedBytes: 800 * 1024 * 1024,
      memoryTotalBytes: 2 * 1024 * 1024 * 1024,
      storageUsedBytes: 3 * 1024 * 1024 * 1024,
      storageTotalBytes: 6 * 1024 * 1024 * 1024,
      storageFreeBytes: 3 * 1024 * 1024 * 1024,
      appVersion: '0.11.0',
      installerVersion: '0.9.0',
      nodeVersion: 'v24.16.0',
      osName: 'Linux',
      osArch: 'x64',
      hostname: 'oculus-01',
      syncStatus: 'success',
      lastSyncAt: new Date().toISOString(),
      syncConflictCount: 0,
      updateAvailable: false,
      latestVersion: null,
      details: {
        dependencies: { pg: '8.23.1', next: '16.4.5', zod: '4.6.7' },
        cpuModel: 'Intel Celeron N4020',
        syncIntervalMinutes: 15,
        thermalZone: 'edge-42',
      },
    },
    canvas: null,
    openConflictsCount: 0,
    recentCommands: [],
    ...overrides,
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

describe('FrameAdminDashboard', () => {
  it('lists real fleet frames, selects an online frame by default, and loads its dashboard', async () => {
    const frames = [
      fleetFrame({ id: 'frame-online', name: 'oculus-01', connectionState: 'online' }),
      fleetFrame({ id: 'frame-stale', name: 'oculus-02', connectionState: 'stale' }),
      fleetFrame({ id: 'frame-never', name: 'lobby-2', connectionState: 'never_seen', lastSeenAt: null, uptimeSeconds: null, cpuUsagePct: null, memoryUsagePct: null, storageUsagePct: null }),
    ]
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/api/instances/fleet')) return Response.json({ frames })
      if (url.includes('/api/instances/frame-online/status')) {
        return Response.json(
          dashboardData({
            instance: { id: 'frame-online', createdAt: new Date().toISOString(), lastSeenAt: new Date().toISOString(), connectionState: 'online' },
            frame: { ...dashboardData().frame!, identifier: 'frame-online', name: 'oculus-01' },
          }),
        )
      }
      if (url.includes('/status')) return Response.json(dashboardData())
      return Response.json({})
    })
    globalThis.fetch = fetchMock as typeof fetch

    render(<FrameAdminDashboard onOpenView={vi.fn()} />)
    await flush()

    expect(screen.getByRole('heading', { name: 'Enrolled Frames' })).toBeTruthy()
    expect(screen.getByText('(3)')).toBeTruthy()
    expect(screen.getByRole('button', { name: /oculus-01/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /oculus-02/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /lobby-2/ })).toBeTruthy()

    // The first online frame is selected instead of the stale or never-seen frames.
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/api/instances/frame-online/status'))).toBe(true)
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/frame-stale/status'))).toBe(false)

    expect(screen.getByText('System Uptime')).toBeTruthy()
    expect(screen.getByText('Recent Commands')).toBeTruthy()
    expect(screen.getByText('Technical Metadata')).toBeTruthy()
    expect(screen.getAllByText('CPU').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Memory').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Storage').length).toBeGreaterThan(0)
    // Real reported metadata reaches the panel, including pass-through detail keys.
    expect(screen.getByText('edge-42')).toBeTruthy()
    expect(screen.getByText('Intel Celeron N4020')).toBeTruthy()
  })

  it('shows reconciled counts from the shared frame directory', async () => {
    const directoryFrames = [
      { id: 'home', name: 'Home', type: 'local' },
      { id: 'lobby', name: 'Lobby', type: 'physical' },
      { id: 'preview', name: 'Preview', type: 'virtual' },
      { id: 'kitchen', name: 'Kitchen', type: 'pending' },
      { id: 'former', name: 'Former display', type: 'virtual', needsAttention: 'revoked' },
    ]
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/api/instances/fleet')) return Response.json({ frames: [fleetFrame()] })
      if (url.endsWith('/api/frames')) return Response.json(directoryFrames)
      return Response.json(dashboardData())
    })
    globalThis.fetch = fetchMock as typeof fetch

    render(<FrameAdminDashboard onOpenView={vi.fn()} />)
    await flush()

    expect(screen.getByRole('status', { name: 'Frame directory counts' }).textContent).toContain(
      'Directory 5: 1 physical · 2 virtual · 1 pending · 1 local · 1 need attention',
    )
  })

  it('filters frames by connection state and updates the dashboard on selection', async () => {
    const frames = [
      fleetFrame({ id: 'frame-a', name: 'oculus-01', connectionState: 'online' }),
      fleetFrame({ id: 'frame-b', name: 'oculus-02', connectionState: 'online' }),
      fleetFrame({ id: 'frame-c', name: 'lobby-2', connectionState: 'never_seen', lastSeenAt: null }),
    ]
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/api/instances/fleet')) return Response.json({ frames })
      if (url.endsWith('/api/frames')) return Response.json([])
      if (url.includes('/api/instances/frame-c/status')) {
        return Response.json(
          dashboardData({
            instance: { id: 'frame-c', createdAt: new Date().toISOString(), lastSeenAt: null, connectionState: 'never_seen' },
            frame: { ...dashboardData().frame!, identifier: 'frame-c', name: 'lobby-2' },
            telemetry: { ...dashboardData().telemetry!, appVersion: '9.9.9', syncStatus: 'success' },
          }),
        )
      }
      return Response.json(
        dashboardData({
          instance: { id: 'frame-a', createdAt: new Date().toISOString(), lastSeenAt: new Date().toISOString(), connectionState: 'online' },
          frame: { ...dashboardData().frame!, identifier: 'frame-a', name: 'oculus-01' },
        }),
      )
    })
    globalThis.fetch = fetchMock as typeof fetch

    render(<FrameAdminDashboard onOpenView={vi.fn()} />)
    await flush()

    expect(screen.getByText((_, element) =>
      element?.tagName === 'P' && element.textContent?.includes('Showing 3 of 3 enrolled frames') === true,
    )).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /^Online/ }))
    expect(screen.getByText((_, element) =>
      element?.tagName === 'P' && element.textContent?.includes('Showing 2 of 3 enrolled frames') === true,
    )).toBeTruthy()
    expect(screen.queryByText('lobby-2')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /^Offline/ }))
    expect(screen.getByText((_, element) =>
      element?.tagName === 'P' && element.textContent?.includes('Showing 1 of 3 enrolled frames') === true,
    )).toBeTruthy()
    expect(screen.getByRole('button', { name: /lobby-2/ })).toBeTruthy()
    expect(screen.queryByText('oculus-02')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /lobby-2/ }))
    await flush()
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/api/instances/frame-c/status'))).toBe(true)
    expect(screen.getAllByText('lobby-2').length).toBeGreaterThan(1)
    expect(screen.getAllByText('v9.9.9').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Never seen').length).toBeGreaterThan(0)
  })

  it('shows an enrollment path when no frames are enrolled and exposes admin views in the tools menu', async () => {
    globalThis.fetch = vi.fn(async () => Response.json({ frames: [] })) as typeof fetch
    const onOpenView = vi.fn()
    render(<FrameAdminDashboard onOpenView={onOpenView} />)
    await flush()

    expect(screen.getByText('No enrolled frames yet')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Issue enrollment code/ }))
    expect(onOpenView).toHaveBeenCalledWith('frames')

    fireEvent.click(screen.getByRole('button', { name: 'Frame administration tools' }))
    await act(async () => { await Promise.resolve() })
    fireEvent.click(screen.getByRole('menuitem', { name: /All conflicts/ }))
    expect(onOpenView).toHaveBeenCalledWith('conflicts')

    fireEvent.click(screen.getByRole('button', { name: 'Frame administration tools' }))
    await act(async () => { await Promise.resolve() })
    fireEvent.click(screen.getByRole('menuitem', { name: /Activity log/ }))
    expect(onOpenView).toHaveBeenCalledWith('audit')
  })

  it('records sidebar sparkline points only when a frame sends a new report', async () => {
    const firstSeenAt = '2026-12-29T10:00:00.000Z'
    const nextSeenAt = '2026-12-29T10:15:00.000Z'
    const status = dashboardData()
    let frames = [fleetFrame({ id: 'frame-a', name: 'oculus-01', lastSeenAt: firstSeenAt, cpuUsagePct: 12.5 })]
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/api/instances/fleet')) return Response.json({ frames })
      return Response.json(status)
    }) as typeof fetch

    render(<FrameAdminDashboard onOpenView={vi.fn()} />)
    await flush()

    await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
    expect(screen.queryByRole('img', { name: /CPU trend/ })).toBeNull()

    frames = [fleetFrame({ id: 'frame-a', name: 'oculus-01', lastSeenAt: nextSeenAt, cpuUsagePct: 30 })]
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
    expect(screen.getByRole('img', { name: /CPU trend from 2 readings/ })).toBeTruthy()

    await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
    expect(screen.getByRole('img', { name: /CPU trend from 2 readings/ })).toBeTruthy()
  })

  it('surfaces fleet errors and retries through the existing fleet endpoint', async () => {
    let calls = 0
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/api/instances/fleet')) {
        calls += 1
        if (calls === 1) return Response.json({ error: 'fleet unavailable' }, { status: 503 })
        return Response.json({ frames: [fleetFrame({ id: 'frame-a', name: 'oculus-01' })] })
      }
      return Response.json(dashboardData())
    }) as typeof fetch

    render(<FrameAdminDashboard onOpenView={vi.fn()} />)
    await flush()

    expect(screen.getByText('fleet unavailable')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Try again/ }))
    await flush()

    expect(calls).toBe(2)
    expect(screen.getByRole('heading', { name: 'Enrolled Frames' })).toBeTruthy()
    expect(screen.getByRole('button', { name: /oculus-01/ })).toBeTruthy()
  })
})

describe('technical metadata', () => {
  it('builds labelled entries from real telemetry, keeps pass-through details, and dedupes Next.js', () => {
    const data = dashboardData()
    const entries = buildMetadataEntries(data)
    const asRecord = Object.fromEntries(entries)

    expect(asRecord.App).toBe('v0.11.0')
    expect(asRecord.Installer).toBe('v0.9.0')
    expect(asRecord.Node).toBe('v24.16.0')
    expect(asRecord['Next.js']).toBe('16.4.5')
    expect(asRecord.pg).toBe('8.23.1')
    expect(asRecord.zod).toBe('4.6.7')
    expect(asRecord.OS).toBe('Linux x64')
    expect(asRecord.Host).toBe('oculus-01')
    expect(asRecord['Sync interval']).toBe('15 min')
    expect(asRecord.thermalZone).toBe('edge-42')
    expect(asRecord.Resolution).toBe('1920 × 1080')
    expect(entries.filter(([label]) => label === 'Next.js')).toHaveLength(1)
    expect(entries.some(([label]) => label === 'next')).toBe(false)
  })

  it('renders metadata gracefully when no telemetry was reported', () => {
    const data = dashboardData({ telemetry: null, frame: null })
    render(<TechnicalMetadata data={data} />)
    expect(screen.getByText('Technical Metadata')).toBeTruthy()
    expect(screen.getByText('Registered')).toBeTruthy()
    expect(screen.queryByText('App')).toBeNull()
  })
})

describe('metric history and sparklines', () => {
  it('records only real readings, caps the history, and renders sparklines only with two or more samples', () => {
    let history = emptyMetricHistory()
    history = appendSample(history, { cpu: 12.5, memory: null, storage: 50 })
    expect(history.cpu).toEqual([12.5])
    expect(history.memory).toEqual([])
    expect(history.storage).toEqual([50])

    for (let index = 0; index < 40; index += 1) {
      history = appendSample(history, { cpu: index, memory: null, storage: null })
    }
    expect(history.cpu).toHaveLength(MAX_HISTORY_SAMPLES)
    expect(history.cpu[history.cpu.length - 1]).toBe(39)
    expect(history.cpu[0]).toBe(16)

    const single = render(<Sparkline values={[12.5]} label="CPU" />)
    expect(single.container.firstChild).toBeNull()
    single.unmount()

    render(<Sparkline values={[10, 20, 15]} label="CPU" />)
    expect(screen.getByRole('img', { name: /CPU trend from 3 readings, latest 15%/ })).toBeTruthy()
  })

  it('formats telemetry values readably without inventing missing data', () => {
    expect(formatUptime(3720)).toBe('1h 2m')
    expect(formatUptime(90060)).toBe('1d 1h')
    expect(formatUptime(null)).toBe('—')
    expect(formatBytes(2 * 1024 * 1024 * 1024)).toBe('2.0 GB')
    expect(formatBytes(null)).toBe('—')
    expect(formatPercent(35.44)).toBe('35.4%')
    expect(formatPercent(46)).toBe('46%')
    expect(formatPercent(null)).toBe('—')
  })
})

describe('sidebar accessibility', () => {
  it('marks the selected frame with aria-current and labels actions', async () => {
    const frames = [fleetFrame({ id: 'frame-a', name: 'oculus-01', connectionState: 'online' })]
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/api/instances/fleet')) return Response.json({ frames })
      return Response.json(dashboardData())
    }) as typeof fetch

    render(<FrameAdminDashboard onOpenView={vi.fn()} />)
    await flush()

    const selected = screen.getByRole('button', { name: /oculus-01/ })
    expect(selected.getAttribute('aria-current')).toBe('true')
    expect(within(selected).getByText('Selected frame')).toBeTruthy()
    expect(within(selected).getByText('Online')).toBeTruthy()
  })
})
