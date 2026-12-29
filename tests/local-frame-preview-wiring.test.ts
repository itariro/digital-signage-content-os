import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.resolve(__dirname, '..')
const editor = readFileSync(path.join(root, 'components/editor/editor.tsx'), 'utf8')
const preview = readFileSync(path.join(root, 'components/editor/preview-overlay.tsx'), 'utf8')

describe('local frame preview wiring', () => {
  it('uses the canvas output hook only for single-frame portals', () => {
    expect(editor).toContain("import { useCanvasOutput } from '@/hooks/use-canvas-output'")
    expect(editor).toContain('const localCanvas = useCanvasOutput(')
    expect(editor).toContain('singleFrame')
  })

  it('renders the status strip and swaps in the canvas preview when live', () => {
    expect(editor).toContain("import { FrameOutputStatus } from './frame-output-status'")
    expect(editor).toContain("import { CanvasOutputPreview } from '@/components/frame/canvas/canvas-output-preview'")
    expect(editor).toContain('<FrameOutputStatus')
    expect(editor).toContain('<CanvasOutputPreview')
    expect(editor).toContain('onToggleLocalEditor')
    expect(editor).toContain("localOutput.mode === 'canvas'")
  })

  it('passes the live canvas source into the preview overlay and skips the local decision request', () => {
    expect(editor).toContain('canvas={')
    expect(editor).toContain('if (!previewOpen) return')
    expect(editor).toContain('if (liveOutputActive)')
    expect(preview).toContain('canvas?: PreviewCanvas | null')
    expect(preview).toContain('<CanvasOutputPreview')
  })
})
