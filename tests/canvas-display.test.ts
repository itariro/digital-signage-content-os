import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.resolve(__dirname, '..')
const display = readFileSync(path.join(root, 'components/frame/frame-display.tsx'), 'utf8')
const stage = readFileSync(path.join(root, 'components/frame/canvas/canvas-stage.tsx'), 'utf8')
const overlay = readFileSync(path.join(root, 'components/frame/canvas/identify-overlay.tsx'), 'utf8')

describe('frame display canvas takeover', () => {
  it('polls canvas state and swaps in the stage', () => {
    expect(display).toContain('/api/canvas/state?frame=')
    expect(display).toContain('canvasRenderModel(')
    expect(display).toContain('<CanvasStage')
    expect(display).not.toContain('setFrameTick')
  })

  it('schedules a render at the next deployment deadline', () => {
    expect(display).toContain('nextCanvasDeadlineMs(')
    expect(display).toContain('window.setTimeout(')
    expect(display).toContain('clearTimeout(')
  })

  it('reports the applied revision, viewport and measured fps', () => {
    expect(display).toContain('/api/canvas/report?frame=')
    expect(display).toContain('appliedRevision: canvasModel ? revision : null')
    expect(display).toContain('fpsAvg: fpsRef.current')
  })

  it('owns the animation loop in the stage and paints through refs', () => {
    expect(stage).toContain('requestAnimationFrame(')
    expect(stage).toContain('paintScene(')
    expect(stage).toContain('sceneAt(')
    expect(stage).toContain('onFps?.(')
    expect(stage).not.toContain('setFrameTick')
  })

  it('keys the animation loop so parent renders do not reset the fps window', () => {
    expect(stage).toContain('canvasLoopKey(')
    expect(stage).toContain('}, [loopKey, onFps])')
    expect(stage).toContain('sceneRef.current')
  })

  it('updates scene opacity in the animation tick', () => {
    expect(stage).toContain('sceneOpacityRef')
    expect(stage).toContain('style.opacity = String(plan.fade)')
  })

  it('keeps the stage filled with the canvas background and handles pre-roll', () => {
    expect(stage).toContain('deployment.config.background')
    expect(stage).toContain('fitScale(')
    expect(stage).toContain("!scene && config.markers !== 'never'")
  })

  it('uses one slewed monotonic clock for the display', () => {
    const hook = readFileSync(path.join(root, 'components/frame/canvas/use-canvas-clock.ts'), 'utf8')
    expect(hook).toContain('slewOffset')
    expect(hook).toContain('Date.now()')
    expect(display).toContain('useCanvasClock(')
    expect(display).toContain('syncedNow()')
    expect(display).toContain('syncedNow={syncedNow}')
    expect(display).not.toContain('Date.now() + clockOffsetMs')
  })

  it('chooses scenes on the shared grid and moves them continuously', () => {
    expect(stage).toContain('quantizeSceneTimeMs(')
    expect(stage).toContain('syncedNowRef.current()')
    expect(stage).toContain('lastGridTime')
    expect(stage).toContain('if (!newGridSlot && !moving) return')
    expect(stage).toContain('Math.max(0, rawT)')
    expect(stage).not.toContain('timestamp - last')
    expect(stage).not.toContain('clockRef')
    expect(overlay).toContain('syncedNow')
  })

  it('clears the scene when playback returns to pre-roll', () => {
    expect(stage).toContain('sceneRef.current = null')
    expect(stage).toContain('setScene(null)')
  })

  it('uses the shared deadline scheduler for identify expiry', () => {
    expect(overlay).toContain('scheduleCanvasDeadline(')
    expect(overlay).not.toContain('setInterval')
  })

  it('starts the dedicated clock probe from the kiosk lifecycle', () => {
    const lifecycle = readFileSync(path.join(root, 'lib/lifecycle/index.ts'), 'utf8')
    expect(lifecycle).toContain('startClockProbe(')
    expect(lifecycle).toContain('stopClockProbe(')
  })

  it('renders identify without a takeover', () => {
    expect(stage).toContain('if (!takeover)')
    expect(stage).toContain('<IdentifyOverlay')
    expect(overlay).toContain('identify.label')
    expect(overlay).toContain('Frame ${identify.marker} of ${identify.count}')
    expect(overlay).toContain('model.slotRect')
    expect(overlay).toContain('clock.quality')
    expect(stage).toContain('NightOverlay')
    expect(stage).toContain('FrameNoticeLayer')
  })

  it('sizes identify content to its stage container so previews do not clip', () => {
    expect(stage).toContain("containerType: 'size'")
    expect(overlay).toContain('48cqmin')
    expect(overlay).toContain('clamp(')
    expect(overlay).not.toContain('55vmin')
    expect(overlay).not.toContain('fontSize: 44')
    expect(overlay).not.toContain('fontSize: 32')
    expect(overlay).not.toContain('fontSize: 26')
    expect(overlay).not.toContain('fontSize: 22')
  })
})
