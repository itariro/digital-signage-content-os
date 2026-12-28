// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { StatusTab } from '@/components/editor/canvas-admin/status-tab'
import type { CanvasStatusRow } from '@/lib/canvas/problems'

const NOW = Date.parse('2026-12-29T12:00:00.000Z')
const POLL_MS = 5000

function row(slotId: string, marker: number, reportedAtMs: number | null): CanvasStatusRow {
  return {
    canvasId: 'canvas-1',
    canvasName: 'Lobby wall',
    slotId,
    marker,
    frameId: `frame-${slotId}`,
    frameName: `Frame ${slotId}`,
    frameExists: true,
    reportedAtMs,
    revision: 3,
    deploymentRevision: 3,
    reportedRevision: reportedAtMs === null ? null : 3,
    effectiveAtMs: null,
    clockOffsetMs: null,
    clockUncertaintyMs: null,
    clockQuality: null,
    viewportW: 1080,
    viewportH: 1920,
    fpsAvg: 60,
    unpublishedChanges: false,
  }
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('canvas status reporting summary', () => {
  it('counts only slots with a recent report instead of every slot row', async () => {
    const rows = [
      row('fresh', 1, NOW - 2000),
      row('never', 2, null),
      row('stale', 3, NOW - 3 * POLL_MS - 1000),
    ]
    globalThis.fetch = vi.fn(async () =>
      Response.json({ rows, serverNow: NOW, pollMs: POLL_MS }),
    ) as typeof fetch

    render(<StatusTab layoutId="canvas-1" />)

    const label = await screen.findByText('Slots reporting')
    expect(label.parentElement?.querySelector('dd')?.textContent).toBe('1')
    expect(screen.getAllByText('No report yet').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Offline').length).toBeGreaterThan(0)
  })
})
