// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { DashboardTab } from '@/components/editor/frame-admin/dashboard-tab'
import type { InstanceCommandRecord, InstanceDashboardData } from '@/lib/console/telemetry-types'

const baseData: InstanceDashboardData = {
  instance: {
    id: 'frame-1',
    createdAt: new Date().toISOString(),
    lastSeenAt: new Date().toISOString(),
    connectionState: 'online',
  },
  frame: null,
  telemetry: null,
  canvas: null,
  openConflictsCount: 0,
  recentCommands: [],
}

const pendingCommand: InstanceCommandRecord = {
  id: 'cmd-1',
  instanceId: 'frame-1',
  action: 'sync_now',
  payload: null,
  status: 'pending',
  createdBy: 'test',
  createdAt: new Date().toISOString(),
  dispatchedAt: null,
  deliveredAt: null,
  completedAt: null,
  result: null,
  error: null,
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

describe('DashboardTab', () => {
  it('keeps Back available when the status request fails', async () => {
    const onBack = vi.fn()
    globalThis.fetch = vi.fn(async () => Response.json({ error: 'status unavailable' }, { status: 503 })) as typeof fetch

    render(<DashboardTab instanceId="frame-1" onBack={onBack} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })

    expect(screen.getByText('status unavailable')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Back/i }))
    expect(onBack).toHaveBeenCalledOnce()
  })

  it('recomputes the polling delay after every status response', async () => {
    let responses = 0
    globalThis.fetch = vi.fn(async () => {
      responses += 1
      return Response.json({ ...baseData, recentCommands: responses === 1 ? [pendingCommand] : [] })
    }) as typeof fetch

    render(<DashboardTab instanceId="frame-1" onBack={vi.fn()} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(responses).toBe(1)

    await act(async () => { await vi.advanceTimersByTimeAsync(4_999) })
    expect(responses).toBe(1)
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(responses).toBe(2)

    await act(async () => { await vi.advanceTimersByTimeAsync(14_999) })
    expect(responses).toBe(2)
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(responses).toBe(3)
  })

  it('shows installed dependency versions without duplicating next and flags conflicts in the sync card', async () => {
    const data: InstanceDashboardData = {
      ...baseData,
      openConflictsCount: 3,
      telemetry: {
        reportedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        uptimeSeconds: 600,
        appUptimeSeconds: 300,
        appStatus: 'healthy',
        systemStatus: 'healthy',
        syncStatus: 'conflicts',
        syncConflictCount: 3,
        details: {
          dependencies: { pg: '8.23.1', next: '16.4.5', zod: '4.6.7' },
        },
      },
    }
    globalThis.fetch = vi.fn(async () => Response.json(data)) as typeof fetch

    render(<DashboardTab instanceId="frame-1" onBack={vi.fn()} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })

    expect(screen.getByText('conflicts')).toBeTruthy()
    expect(screen.getByText('3 conflicts')).toBeTruthy()
    expect(screen.getByText('3 sync conflicts detected')).toBeTruthy()

    const metadataToggle = screen.getByRole('button', { name: /Technical Metadata/i })
    expect(metadataToggle.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('pg').parentElement?.textContent).toBe('pg8.23.1')
    expect(screen.getByText('zod').parentElement?.textContent).toBe('zod4.6.7')
    expect(screen.getByText('Next.js').parentElement?.textContent).toBe('Next.js16.4.5')
    expect(screen.queryByText('next')).toBeNull()

    fireEvent.click(metadataToggle)
    await act(async () => { await Promise.resolve() })
    expect(metadataToggle.getAttribute('aria-expanded')).toBe('false')
  })

  it('clears conflict actions once the server reports no open conflicts, even when telemetry lags', async () => {
    const data: InstanceDashboardData = {
      ...baseData,
      openConflictsCount: 0,
      telemetry: {
        reportedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        uptimeSeconds: 600,
        appUptimeSeconds: 300,
        appStatus: 'healthy',
        systemStatus: 'healthy',
        syncStatus: 'conflicts',
        syncConflictCount: 3,
        lastSyncAt: new Date().toISOString(),
      },
    }
    globalThis.fetch = vi.fn(async () => Response.json(data)) as typeof fetch

    render(<DashboardTab instanceId="frame-1" onBack={vi.fn()} onResolveConflicts={vi.fn()} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })

    expect(screen.getByText('conflicts')).toBeTruthy()
    expect(screen.queryByText('3 conflicts')).toBeNull()
    expect(screen.queryByText(/sync conflicts detected/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Resolve Conflicts' })).toBeNull()
  })

  it('only offers cancel for commands the cancel endpoint accepts', async () => {
    const acknowledged: InstanceCommandRecord = {
      ...pendingCommand,
      id: 'cmd-ack',
      status: 'running',
      dispatchedAt: new Date().toISOString(),
      deliveredAt: new Date().toISOString(),
    }
    const unacknowledged: InstanceCommandRecord = {
      ...pendingCommand,
      id: 'cmd-claimed',
      status: 'running',
      dispatchedAt: new Date().toISOString(),
      deliveredAt: null,
    }
    const renderWith = async (command: InstanceCommandRecord) => {
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes('/status')) {
          return Response.json({ ...baseData, recentCommands: [command] })
        }
        return Response.json({ ok: true })
      }) as typeof fetch
      render(<DashboardTab instanceId="frame-1" onBack={vi.fn()} />)
      await act(async () => { await vi.advanceTimersByTimeAsync(0) })
      fireEvent.click(screen.getByRole('button', { name: 'Actions for Sync Now command' }))
      await act(async () => { await Promise.resolve() })
    }

    await renderWith(acknowledged)
    expect(screen.getByRole('menuitem', { name: 'View details' })).toBeTruthy()
    expect(screen.queryByRole('menuitem', { name: 'Cancel command' })).toBeNull()
    cleanup()

    await renderWith(unacknowledged)
    expect(screen.getByRole('menuitem', { name: 'Cancel command' })).toBeTruthy()
  })

  it('keeps one history point per telemetry report across repeated status polls', async () => {
    let reportedAt = '2026-12-29T10:00:00.000Z'
    let updatedAt = '2026-12-29T10:00:00.000Z'
    const telemetry = () => ({
      reportedAt,
      updatedAt,
      uptimeSeconds: 600,
      appUptimeSeconds: 300,
      appStatus: 'healthy' as const,
      systemStatus: 'healthy' as const,
      cpuUsagePct: 20,
      memoryUsedBytes: 1024,
      memoryTotalBytes: 2048,
      storageUsedBytes: 1024,
      storageTotalBytes: 2048,
    })
    globalThis.fetch = vi.fn(async () => Response.json({ ...baseData, telemetry: telemetry() })) as typeof fetch

    render(<DashboardTab instanceId="frame-1" onBack={vi.fn()} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.queryByRole('img', { name: /CPU trend/ })).toBeNull()

    await act(async () => { await vi.advanceTimersByTimeAsync(15_000) })
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000) })
    expect(screen.queryByRole('img', { name: /CPU trend/ })).toBeNull()

    reportedAt = '2026-12-29T10:15:00.000Z'
    updatedAt = '2026-12-29T10:15:00.000Z'
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000) })
    expect(screen.getByRole('img', { name: /CPU trend from 2 readings/ })).toBeTruthy()

    await act(async () => { await vi.advanceTimersByTimeAsync(15_000) })
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000) })
    expect(screen.getByRole('img', { name: /CPU trend from 2 readings/ })).toBeTruthy()
  })

  it('ignores updatedAt-only telemetry changes after an update check mirrors metadata', async () => {
    const reportedAt = '2026-12-29T10:00:00.000Z'
    let updatedAt = '2026-12-29T10:00:00.000Z'
    const telemetry = () => ({
      reportedAt,
      updatedAt,
      uptimeSeconds: 600,
      appUptimeSeconds: 300,
      appStatus: 'healthy' as const,
      systemStatus: 'healthy' as const,
      cpuUsagePct: 20,
      memoryUsedBytes: 1024,
      memoryTotalBytes: 2048,
      storageUsedBytes: 1024,
      storageTotalBytes: 2048,
      updateAvailable: true,
      latestVersion: '0.11.0',
    })
    globalThis.fetch = vi.fn(async () => Response.json({ ...baseData, telemetry: telemetry() })) as typeof fetch

    render(<DashboardTab instanceId="frame-1" onBack={vi.fn()} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.queryByRole('img', { name: /CPU trend/ })).toBeNull()

    updatedAt = '2026-12-29T10:01:00.000Z'
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000) })
    updatedAt = '2026-12-29T10:02:00.000Z'
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000) })
    expect(screen.queryByRole('img', { name: /CPU trend/ })).toBeNull()
  })

  it('asks for confirmation before applying or rolling back an update', async () => {
    const data: InstanceDashboardData = {
      ...baseData,
      telemetry: {
        reportedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        uptimeSeconds: 600,
        appUptimeSeconds: 300,
        appStatus: 'healthy',
        systemStatus: 'healthy',
        updateAvailable: true,
        latestVersion: '0.11.0',
      },
    }
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('/status')) return Response.json(data)
      return Response.json({ ok: true })
    })
    globalThis.fetch = fetchMock as typeof fetch

    render(<DashboardTab instanceId="frame-1" onBack={vi.fn()} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })

    fireEvent.click(screen.getByRole('button', { name: 'Updates' }))
    await act(async () => { await Promise.resolve() })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rollback Update' }))
    await act(async () => { await Promise.resolve() })
    expect(screen.getByText('Roll back the update?')).toBeTruthy()
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/actions'))).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    await act(async () => { await Promise.resolve() })
    const actionCall = fetchMock.mock.calls.find(([input]) => String(input).includes('/actions'))
    expect(actionCall).toBeDefined()
    expect(JSON.parse(String(actionCall?.[1]?.body ?? '{}'))).toMatchObject({ action: 'app_update_rollback' })
  })

  it('dispatches confirmed actions and closes the dialog', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/status')) return Response.json(baseData)
      if (url.includes('/actions')) return Response.json({ ok: true })
      return Response.json({})
    })
    globalThis.fetch = fetchMock as typeof fetch

    render(<DashboardTab instanceId="frame-1" onBack={vi.fn()} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })

    fireEvent.click(screen.getByRole('button', { name: 'Restart App' }))
    await act(async () => { await Promise.resolve() })
    expect(screen.getByText('Restart the app?')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    await act(async () => { await Promise.resolve() })

    const actionCall = fetchMock.mock.calls.find(([input]) => String(input).includes('/actions'))
    expect(actionCall).toBeDefined()
    expect(JSON.parse(String(actionCall?.[1]?.body ?? '{}'))).toMatchObject({ action: 'app_restart' })
    expect(screen.queryByText('Restart the app?')).toBeNull()
  })

  it('dispatches actions that do not require confirmation directly', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/status')) return Response.json(baseData)
      if (url.includes('/actions')) return Response.json({ ok: true })
      return Response.json({})
    })
    globalThis.fetch = fetchMock as typeof fetch

    render(<DashboardTab instanceId="frame-1" onBack={vi.fn()} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })

    fireEvent.click(screen.getByRole('button', { name: 'Sync Now' }))
    await act(async () => { await Promise.resolve() })

    const actionCall = fetchMock.mock.calls.find(([input]) => String(input).includes('/actions'))
    expect(actionCall).toBeDefined()
    expect(JSON.parse(String(actionCall?.[1]?.body ?? '{}'))).toMatchObject({ action: 'sync_now' })
  })

  it('opens the existing conflict-resolution workflow from the sync conflict banner', async () => {
    const data: InstanceDashboardData = {
      ...baseData,
      openConflictsCount: 2,
      telemetry: {
        reportedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        uptimeSeconds: 600,
        appUptimeSeconds: 300,
        appStatus: 'healthy',
        systemStatus: 'healthy',
        syncStatus: 'conflicts',
        syncConflictCount: 1,
        lastSyncAt: new Date().toISOString(),
      },
    }
    globalThis.fetch = vi.fn(async () => Response.json(data)) as typeof fetch
    const onResolveConflicts = vi.fn()

    render(<DashboardTab instanceId="frame-1" onBack={vi.fn()} onResolveConflicts={onResolveConflicts} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })

    expect(screen.getByText('2 sync conflicts detected')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Resolve Conflicts' }))
    expect(onResolveConflicts).toHaveBeenCalledOnce()
  })

  it('sends diagnostic, log, and error-clearing payloads through the actions endpoint', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/status')) return Response.json(baseData)
      return Response.json({ ok: true })
    })
    globalThis.fetch = fetchMock as typeof fetch

    render(<DashboardTab instanceId="frame-1" onBack={vi.fn()} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })

    const lastActionBody = () => {
      const calls = fetchMock.mock.calls.filter(([input]) => String(input).includes('/actions'))
      return JSON.parse(String(calls[calls.length - 1]?.[1]?.body ?? '{}'))
    }

    fireEvent.click(screen.getByRole('button', { name: /Fix & Diagnose/ }))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(lastActionBody()).toMatchObject({ action: 'app_diagnostics', payload: { fix: true } })

    fireEvent.click(screen.getByRole('button', { name: 'Fetch Logs' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(lastActionBody()).toMatchObject({ action: 'fetch_logs', payload: { lines: 100 } })

    fireEvent.click(screen.getByRole('button', { name: 'Diagnostics' }))
    await act(async () => { await Promise.resolve() })
    fireEvent.click(screen.getByRole('menuitem', { name: /Run Diagnostics/ }))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(lastActionBody()).toMatchObject({ action: 'app_diagnostics', payload: { fix: false } })

    fireEvent.click(screen.getByRole('button', { name: 'Clear Sync Errors' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(lastActionBody()).toMatchObject({ action: 'clear_sync_errors' })
  })

  it('disables a command while the same action is already queued or running', async () => {
    globalThis.fetch = vi.fn(async () => Response.json({ ...baseData, recentCommands: [pendingCommand] })) as typeof fetch

    render(<DashboardTab instanceId="frame-1" onBack={vi.fn()} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })

    expect(screen.getByRole('button', { name: 'Sync Now' }).hasAttribute('disabled')).toBe(true)
    expect(screen.getByRole('button', { name: 'Reboot Device' }).hasAttribute('disabled')).toBe(false)
  })

  it('renders command history columns and cancels pending commands through the existing endpoint', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/status')) return Response.json({ ...baseData, recentCommands: [pendingCommand] })
      return Response.json({ ok: true })
    })
    globalThis.fetch = fetchMock as typeof fetch

    render(<DashboardTab instanceId="frame-1" onBack={vi.fn()} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })

    for (const column of ['Command', 'Details', 'Status', 'Timestamp', 'Action']) {
      expect(screen.getByRole('columnheader', { name: column })).toBeTruthy()
    }
    expect(screen.getByText('History of executed actions and system updates')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Actions for Sync Now command' }))
    await act(async () => { await Promise.resolve() })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Cancel command' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })

    const cancelCall = fetchMock.mock.calls.find(([input]) => String(input).includes('/actions/cmd-1/cancel'))
    expect(cancelCall).toBeDefined()
    expect(cancelCall?.[1]?.method).toBe('POST')
  })

  it('expands command details with the stored payload and reported logs', async () => {
    const logsCommand: InstanceCommandRecord = {
      ...pendingCommand,
      id: 'cmd-logs',
      action: 'fetch_logs',
      payload: { lines: 100 },
      status: 'completed',
      completedAt: new Date().toISOString(),
      result: { ok: true, summary: 'Fetched logs', stdout: 'line one\nline two' },
    }
    globalThis.fetch = vi.fn(async () => Response.json({ ...baseData, recentCommands: [logsCommand] })) as typeof fetch

    render(<DashboardTab instanceId="frame-1" onBack={vi.fn()} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })

    fireEvent.click(screen.getByRole('button', { name: 'Actions for Fetch Logs command' }))
    await act(async () => { await Promise.resolve() })
    expect(screen.getByRole('menuitem', { name: /Copy logs/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('menuitem', { name: 'View details' }))
    await act(async () => { await Promise.resolve() })

    expect(screen.getByText('Action key')).toBeTruthy()
    expect(screen.getByText(/"lines": 100/)).toBeTruthy()
    expect(screen.getByText(/line one/)).toBeTruthy()
  })
})
