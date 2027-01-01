// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { FrameSwitcher } from '@/components/editor/frame-switcher'
import type { Frame } from '@/lib/frame-directory'

const frame: Frame = {
  id: 'physical-1',
  name: 'Lobby display',
  type: 'physical',
  layoutId: 'layout-1',
  layoutName: 'Morning',
  layouts: [{ id: 'layout-1', name: 'Morning' }],
  resolutionWidth: 1920,
  resolutionHeight: 1080,
  screenWidthMm: null,
  screenHeightMm: null,
  output: {
    mode: 'local',
    layoutId: 'layout-1',
    layoutName: 'Morning',
    albumName: null,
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
  },
  enrollment: {
    instanceId: 'device-1',
    endpointOrigin: null,
    paired: true,
    syncEnabled: true,
    lastSyncAt: new Date().toISOString(),
    lastError: null,
    running: false,
  },
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async () =>
    new Response(JSON.stringify([frame]), { status: 200 }),
  ))
})

function renderPicker(onSelectFrame = vi.fn(() => true)) {
  return render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <FrameSwitcher currentFrameId={frame.id} onSelectFrame={onSelectFrame} />
    </SWRConfig>,
  )
}

describe('FrameSwitcher directory', () => {
  it('keeps the picker compact and puts selected-frame telemetry and actions inside its card', async () => {
    const onSelectFrame = vi.fn(() => true)
    renderPicker(onSelectFrame)

    fireEvent.click(await screen.findByRole('button', { name: 'Frames 1' }))
    const card = await screen.findByRole('article')

    expect(within(card).getByText('Screen: local layout Morning')).toBeTruthy()
    expect(within(card).getByText(/Enrolled as device-1.*Synced/)).toBeTruthy()
    expect(within(card).getByRole('button', { name: 'Copy Lobby display URL' })).toBeTruthy()
    expect(within(card).getByRole('button', { name: 'Edit Lobby display' })).toBeTruthy()
    expect(within(card).getByRole('link', { name: 'Open Lobby display' })).toBeTruthy()
    expect(card.className).toContain('p-2')
    expect(card.querySelector('.max-w-20')).toBeTruthy()
    const actions = within(card).getByRole('group', { name: 'Lobby display actions' })
    expect(actions.className).toContain('mt-1')
    expect(actions.className).toContain('pt-0.5')
    const copyButton = within(actions).getByRole('button', { name: 'Copy Lobby display URL' })
    expect(copyButton.className).toContain('size-6')
    expect(copyButton.className).toContain('[@media(pointer:coarse)]:min-h-11')
    expect(screen.queryByRole('combobox', { name: 'Local layout for Lobby display' })).toBeNull()

    const popover = document.querySelector('[data-slot="popover-content"]')
    expect(popover?.className).toContain('w-[min(94dvw,28rem)]')

    const frameSection = screen.getByRole('region', { name: 'Frames' })
    expect(frameSection.querySelector('.flex.flex-col.gap-3')).toBeTruthy()
    expect(frameSection.querySelector('.grid-cols-2')).toBeNull()

    fireEvent.click(within(card).getByRole('button', { name: 'Select Lobby display' }))
    expect(onSelectFrame).toHaveBeenCalledWith(frame.id)
  })
})
