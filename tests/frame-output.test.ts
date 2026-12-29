import { describe, expect, it } from 'vitest'
import { summarizeFrameOutput } from '@/lib/frame-output'
import { defaultSlideshow } from '@/lib/albums'
import type { CanvasDeployment, CanvasState, FrameStore } from '@/lib/types'

const album = {
  id: 'album-1',
  name: 'Wall Album',
  theme: 'canvas' as const,
  items: [],
  scenes: [],
  slideshow: defaultSlideshow('canvas'),
  createdAt: '2026-12-29T00:00:00.000Z',
  updatedAt: '2026-12-29T00:00:00.000Z',
}

const localAlbum = {
  id: 'local-album',
  name: 'Local Album',
  theme: 'photos' as const,
  items: [],
  slideshow: defaultSlideshow('photos'),
  createdAt: '2026-12-29T00:00:00.000Z',
  updatedAt: '2026-12-29T00:00:00.000Z',
}

function store(): FrameStore {
  return {
    activeId: 'layout-1',
    layouts: [{
      id: 'layout-1',
      name: 'Local Layout',
      createdAt: '2026-12-29T00:00:00.000Z',
      updatedAt: '2026-12-29T00:00:00.000Z',
      widgets: [],
      settings: {
        resolution: '1080x1920',
        background: '',
        dim: 0,
        locationName: '',
        lat: 0,
        lon: 0,
        units: 'metric',
        snap: true,
        gridSize: 20,
        albumId: 'local-album',
      },
    }],
    albums: [localAlbum, album],
    presets: [],
    customFonts: [],
    schedule: { enabled: false, rules: [], night: { enabled: false, start: '22:00', end: '06:00', brightness: 50, warmth: 0, hideSeconds: false } },
    experiences: { enabled: false, rules: [], settings: { schoolHolidays: [] } },
  }
}

function deployment(overrides: Partial<CanvasDeployment> = {}): CanvasDeployment {
  return {
    canvasId: 'canvas-1',
    name: 'Preview Wall',
    revision: 3,
    effectiveAt: 1_000,
    releaseAt: null,
    slotId: 'slot-2',
    config: {
      arrangement: 'row',
      gap: 0,
      align: 'center',
      slots: [
        { id: 'slot-1', frameId: 'frame-a', offset: { x: 0, y: 0 }, scale: 1 },
        { id: 'slot-2', frameId: 'frame-b', offset: { x: 0, y: 0 }, scale: 1 },
      ],
      background: '#000000',
      markers: 'identify',
      notifications: 'suppress',
      nightMode: 'inherit',
      maxFps: 30,
      bezelMode: 'show',
      unitMode: 'pixels',
    },
    album: { id: 'album-1', name: 'Wall Album', scenes: [], order: 'sequence', crossfadeMs: 400 },
    ...overrides,
  }
}

function state(overrides: Partial<CanvasState> = {}): CanvasState {
  return { v: 1, active: null, pending: null, identify: null, ...overrides }
}

describe('summarizeFrameOutput', () => {
  it('returns local layout and album when there is no canvas activity', () => {
    expect(summarizeFrameOutput(store(), null, 2_000)).toMatchObject({
      mode: 'local',
      layoutId: 'layout-1',
      layoutName: 'Local Layout',
      albumName: 'Local Album',
      canvasId: null,
      canvasName: null,
    })
  })

  it('reports a live canvas takeover with slot marker and album', () => {
    expect(summarizeFrameOutput(store(), state({ active: deployment() }), 2_000)).toMatchObject({
      mode: 'canvas',
      layoutName: 'Local Layout',
      albumName: 'Wall Album',
      canvasId: 'canvas-1',
      canvasName: 'Preview Wall',
      canvasRevision: 3,
      slotId: 'slot-2',
      marker: 2,
      count: 2,
      effectiveAt: 1_000,
      releaseAt: null,
    })
  })

  it('promotes an elapsed pending deployment to live canvas', () => {
    expect(summarizeFrameOutput(store(), state({ pending: deployment({ effectiveAt: 1_500 }) }), 2_000).mode).toBe('canvas')
  })

  it('reports a future pending canvas as scheduled and keeps local layout visible', () => {
    expect(summarizeFrameOutput(store(), state({ pending: deployment({ effectiveAt: 5_000 }) }), 2_000)).toMatchObject({
      mode: 'scheduled',
      preRoll: false,
      layoutName: 'Local Layout',
      canvasName: 'Preview Wall',
      albumName: 'Wall Album',
      effectiveAt: 5_000,
    })
  })

  it('reports active pre-roll as scheduled with pre-roll set', () => {
    expect(summarizeFrameOutput(store(), state({ active: deployment({ effectiveAt: 5_000 }) }), 2_000)).toMatchObject({
      mode: 'scheduled',
      preRoll: true,
      layoutName: 'Local Layout',
      canvasName: 'Preview Wall',
    })
  })

  it('treats malformed canvas state and deployments as local output', () => {
    const malformed = { v: 1, active: { canvasId: 'broken', config: null }, pending: null, identify: null } as unknown as CanvasState
    expect(summarizeFrameOutput(store(), malformed, 2_000)).toMatchObject({ mode: 'local', layoutId: 'layout-1' })

    const badPending = {
      v: 1,
      active: null,
      pending: { ...deployment({ effectiveAt: 5_000 }), config: { ...deployment().config, slots: null } },
      identify: null,
    } as unknown as CanvasState
    expect(summarizeFrameOutput(store(), badPending, 2_000).mode).toBe('local')

    const badIdentify = { v: 1, active: null, pending: null, identify: { until: 5_000 } } as unknown as CanvasState
    expect(summarizeFrameOutput(store(), badIdentify, 2_000).mode).toBe('local')

    expect(summarizeFrameOutput(store(), 'corrupt' as unknown as CanvasState, 2_000).mode).toBe('local')
    expect(summarizeFrameOutput(store(), [] as unknown as CanvasState, 2_000).mode).toBe('local')
  })

  it('drops only the malformed part of a canvas state', () => {
    const mixed = {
      v: 1,
      active: { canvasId: 'broken' },
      pending: deployment({ effectiveAt: 5_000 }),
      identify: null,
    } as unknown as CanvasState
    expect(summarizeFrameOutput(store(), mixed, 2_000)).toMatchObject({
      mode: 'scheduled',
      canvasName: 'Preview Wall',
    })
  })

  it('ignores a released active deployment', () => {
    expect(summarizeFrameOutput(store(), state({ active: deployment({ releaseAt: 1_500 }) }), 2_000).mode).toBe('local')
  })

  it('ignores a deployment whose slot is missing from the config', () => {
    expect(summarizeFrameOutput(store(), state({ active: deployment({ slotId: 'slot-missing' }) }), 2_000).mode).toBe('local')
  })

  it('reports an active identify request over the canvas', () => {
    expect(summarizeFrameOutput(store(), state({
      active: deployment(),
      identify: {
        until: 5_000,
        canvasName: 'Preview Wall',
        frameId: 'frame-b',
        label: 'Right screen',
        marker: 2,
        count: 2,
      },
    }), 2_000)).toMatchObject({
      mode: 'identify',
      canvasName: 'Preview Wall',
      marker: 2,
      count: 2,
      identifyUntil: 5_000,
    })
  })

  it('ignores an expired identify request', () => {
    expect(summarizeFrameOutput(store(), state({
      identify: { until: 1_000, canvasName: 'Preview Wall', frameId: 'frame-b', label: null, marker: 2, count: 2 },
    }), 2_000).mode).toBe('local')
  })
})
