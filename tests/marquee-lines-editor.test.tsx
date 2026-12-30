// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MarqueeLinesEditor } from '@/components/editor/canvas-admin/marquee-lines-editor'

vi.mock('@/lib/canvas/measure-client', () => ({
  withMeasuredStrip: (config: { lines: string[]; fontSize: number }) => ({
    ...config,
    strip: {
      lengthPx: config.lines.join('\n').length * config.fontSize,
      crossPx: 100,
      segments: config.lines.map((text, index) => ({ text, at: index * 10, w: 10 })),
    },
  }),
}))

function Harness({ onSave }: { onSave: (config: Record<string, unknown>) => void }) {
  const [config, setConfig] = useState<Record<string, unknown>>({
    lines: ['Hello'],
    layout: 'line',
    separator: ' ',
    fontSize: 400,
    lineHeight: 200,
    style: {},
  })
  const lines = config.lines as string[]

  return (
    <>
      <button type="button" onClick={() => setConfig((current) => ({ ...current, fontSize: 200 }))}>
        Shrink font
      </button>
      <button type="button" onClick={() => onSave(config)}>
        Save
      </button>
      <MarqueeLinesEditor
        config={config}
        value={lines}
        maxLines={200}
        maxLength={300}
        onChange={(next, strip) => {
          setConfig((current) => {
            const updated: Record<string, unknown> = { ...current, lines: next }
            if (strip === undefined) return updated
            if (strip === null) {
              delete updated.strip
              return updated
            }
            return { ...updated, strip }
          })
        }}
      />
    </>
  )
}

afterEach(cleanup)

describe('MarqueeLinesEditor', () => {
  it('keeps a pending text edit when a font change makes it fit', () => {
    const saved: Array<Record<string, unknown>> = []
    render(<Harness onSave={(config) => saved.push(config)} />)

    const longText = 'a'.repeat(50)
    fireEvent.change(screen.getByLabelText('Marquee lines'), { target: { value: longText } })
    expect(screen.getByText(/Text is too long/)).toBeTruthy()

    fireEvent.click(screen.getByText('Shrink font'))
    expect(screen.queryByText(/Text is too long/)).toBeNull()
    expect((screen.getByLabelText('Marquee lines') as HTMLTextAreaElement).value).toBe(longText)

    fireEvent.click(screen.getByText('Save'))
    expect(saved.at(-1)?.lines).toEqual([longText])
    expect((saved.at(-1)?.strip as { lengthPx: number }).lengthPx).toBe(10_000)
  })
})
