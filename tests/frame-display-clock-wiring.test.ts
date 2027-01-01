import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.resolve(__dirname, '..')
const display = readFileSync(path.join(root, 'components/frame/frame-display.tsx'), 'utf8')
const hook = readFileSync(path.join(root, 'hooks/use-canvas-output.ts'), 'utf8')

describe('frame clock wiring', () => {
  it('resolves the display night mode in the frame timezone', () => {
    expect(display).toContain('resolveOptionalTimezone(\n    store.schedule?.timezone || store.experiences?.settings?.timezone,\n    canvasData?.timezone,\n  )')
    expect(display).toContain('clockParts(now ?? new Date(), frameTimeZone)')
  })

  it('samples the frame host clock alongside the canvas snapshot', () => {
    const fetchers = [
      display.slice(display.indexOf('const canvasFetcher ='), display.indexOf('function subscribeResize')),
      hook.slice(hook.indexOf('const fetcher ='), hook.indexOf('export function useCanvasOutput')),
    ]
    for (const fetcher of fetchers) {
      const requestedAt = fetcher.indexOf('const requestedAt = Date.now()')
      const fetched = fetcher.indexOf('await ')
      const receivedAt = fetcher.indexOf('const receivedAt = Date.now()')
      const parsed = fetcher.indexOf('.json()')
      expect(requestedAt).toBeGreaterThanOrEqual(0)
      expect(fetched).toBeGreaterThan(requestedAt)
      expect(receivedAt).toBeGreaterThan(fetched)
      expect(parsed).toBeGreaterThan(receivedAt)
      expect(fetcher).toContain('return { ...data, requestedAt, receivedAt }')
    }
    expect(display).toContain('useCanvasClock(canvasData?.clock ?? SYSTEM_CLOCK, frameClock)')
    expect(display).toContain('requestedAtMs: canvasData.requestedAt')
    expect(hook).toContain('useCanvasClock(data?.clock ?? SYSTEM_CLOCK, frameClock)')
    expect(hook).toContain('requestedAtMs: data.requestedAt')
  })
})
