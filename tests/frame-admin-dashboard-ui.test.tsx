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

    fireEvent.click(screen.getByRole('button', { name: /Versions & Dependencies/i }))
    await act(async () => { await Promise.resolve() })
    expect(screen.getByText('pg').parentElement?.textContent).toBe('pg8.23.1')
    expect(screen.getByText('zod').parentElement?.textContent).toBe('zod4.6.7')
    expect(screen.getByText('Next.js').parentElement?.textContent).toBe('Next.js16.4.5')
    expect(screen.queryByText('next')).toBeNull()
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
})
