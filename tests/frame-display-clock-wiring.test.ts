import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.resolve(__dirname, '..')
const display = readFileSync(path.join(root, 'components/frame/frame-display.tsx'), 'utf8')
const hook = readFileSync(path.join(root, 'hooks/use-canvas-output.ts'), 'utf8')

describe('frame clock wiring', () => {
  it('resolves the display night mode in the frame timezone', () => {
    expect(display).toContain('resolveOptionalTimezone(store.experiences?.settings?.timezone, canvasData?.timezone)')
    expect(display).toContain('clockParts(now ?? new Date(), frameTimeZone)')
  })

  it('samples the frame host clock alongside the canvas snapshot', () => {
    expect(display).toContain('receivedAt: Date.now()')
    expect(display).toContain('useCanvasClock(canvasData?.clock ?? SYSTEM_CLOCK, frameClock)')
    expect(hook).toContain('receivedAt: Date.now()')
    expect(hook).toContain('useCanvasClock(data?.clock ?? SYSTEM_CLOCK, frameClock)')
  })
})
