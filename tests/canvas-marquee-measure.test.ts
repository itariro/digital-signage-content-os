import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MarqueeConfig } from '@/lib/types'

function stubCanvas(fonts: Record<string, string>) {
  let font = '10px sans-serif'
  const context = {
    get font() {
      return font
    },
    set font(value: string) {
      if (!value.includes('var(')) font = value
    },
    measureText(text: string) {
      return { width: font.includes('Resolved Bebas') ? text.length * 100 : text.length * 5 }
    },
  }
  vi.stubGlobal('document', {
    documentElement: {},
    createElement: () => ({ getContext: () => context }),
  })
  vi.stubGlobal('getComputedStyle', () => ({
    getPropertyValue: (name: string) => fonts[name] ?? '',
  }))
  return context
}

const config = {
  lines: ['Hello, person'],
  layout: 'line',
  separator: '   •   ',
  direction: 'left',
  orientation: 'upright',
  speed: 240,
  repeat: true,
  gap: 600,
  lineHeight: 200,
  fontSize: 160,
  align: 'center',
  crossOffset: 0,
  style: { fontFamily: 'bebas', fontWeight: 700, letterSpacing: 0 },
} as MarqueeConfig

describe('measureMarquee', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('resolves CSS font variables before measuring text', async () => {
    const { measureMarquee } = await import('@/lib/canvas/measure-client')
    const context = stubCanvas({ '--font-bebas': "'Resolved Bebas', Impact" })

    const strip = measureMarquee({ ...config, style: { ...config.style } })

    expect(context.font).not.toContain('var(')
    expect(context.font).toContain('Resolved Bebas')
    expect(strip.lengthPx).toBe(1300)
  })

  it('falls back to literal font families when the CSS variable is missing', async () => {
    const { measureMarquee } = await import('@/lib/canvas/measure-client')
    const context = stubCanvas({})

    const strip = measureMarquee({ ...config, style: { ...config.style } })

    expect(context.font).not.toContain('var(')
    expect(context.font).toContain('Impact')
    expect(strip.lengthPx).toBe(65)
  })

  it('rejects a measured strip above the safe ceiling', async () => {
    const { measureMarquee } = await import('@/lib/canvas/measure-client')
    const { marqueeStripSchema, MAX_MARQUEE_STRIP_AUTHORING_PX } = await import('@/lib/canvas/schema')
    stubCanvas({ '--font-bebas': "'Resolved Bebas', Impact" })

    const strip = measureMarquee({
      ...config,
      lines: Array.from({ length: 44 }, () => 'Hello, person'),
      style: { ...config.style },
    })

    expect(strip.lengthPx).toBeGreaterThan(MAX_MARQUEE_STRIP_AUTHORING_PX)
    expect(marqueeStripSchema.safeParse(strip).success).toBe(false)
  })

  it('accepts legacy strips between the authoring ceiling and the original 32000 px limit', async () => {
    const { marqueeStripSchema, MAX_MARQUEE_STRIP_AUTHORING_PX } = await import('@/lib/canvas/schema')
    const legacy = {
      lengthPx: 20_000,
      crossPx: 200,
      segments: [{ text: 'Hello, wall', at: 0, w: 20_000 }],
    }

    expect(legacy.lengthPx).toBeGreaterThan(MAX_MARQUEE_STRIP_AUTHORING_PX)
    expect(marqueeStripSchema.safeParse(legacy).success).toBe(true)
  })

  it('blocks new over-limit strips but allows unchanged legacy strips', async () => {
    const { marqueeAuthoringIssues } = await import('@/lib/canvas/schema')
    const scene = {
      id: 'scene-1',
      name: 'Marquee',
      enabled: true,
      durationSec: 60,
      seed: 1,
      type: 'marquee' as const,
      config: {
        ...config,
        lines: ['Hello, person'],
        style: { ...config.style },
        strip: {
          lengthPx: 20_000,
          crossPx: 200,
          segments: [{ text: 'Hello, person', at: 0, w: 20_000 }],
        },
      },
    }

    expect(marqueeAuthoringIssues({ scenes: [scene] }, null)).toHaveLength(1)
    expect(marqueeAuthoringIssues({ scenes: [scene] }, { scenes: [scene] })).toHaveLength(0)
    const reordered = {
      ...scene,
      config: {
        ...scene.config,
        strip: {
          ...scene.config.strip,
          segments: [{ w: 20_000, at: 0, text: 'Hello, person' }],
        },
      },
    }
    expect(marqueeAuthoringIssues({ scenes: [reordered] }, { scenes: [scene] })).toHaveLength(0)
    const edited = { ...scene, config: { ...scene.config, fontSize: 200 } }
    expect(marqueeAuthoringIssues({ scenes: [edited] }, { scenes: [scene] })).toHaveLength(1)
  })
})
