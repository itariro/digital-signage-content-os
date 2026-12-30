// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MarqueeLinesEditor } from '@/components/editor/canvas-admin/marquee-lines-editor'
import { marqueeAuthoringIssues } from '@/lib/canvas/schema'
import type { CanvasScene, MarqueeConfig } from '@/lib/types'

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
  const scene = {
    id: 'scene-1',
    name: 'Marquee',
    enabled: true,
    durationSec: 60,
    seed: 1,
    type: 'marquee',
    config: config as unknown as MarqueeConfig,
  } as CanvasScene
  const blocked = marqueeAuthoringIssues({ scenes: [scene] }, null).length > 0

  return (
    <>
      <button type="button" onClick={() => setConfig((current) => ({ ...current, fontSize: 200 }))}>
        Shrink font
      </button>
      <button type="button" disabled={blocked} onClick={() => onSave(config)}>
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

function ColorHarness({ onChange }: { onChange: (value: string[]) => void }) {
  const [value, setValue] = useState(['#111111'])
  return (
    <MarqueeLinesEditor
      config={{ style: {} }}
      value={value}
      maxLines={8}
      maxLength={20}
      colorMode
      onChange={(next) => {
        setValue(next)
        onChange(next)
      }}
    />
  )
}

afterEach(cleanup)

describe('MarqueeLinesEditor', () => {
  it('blocks Save while a pending text edit is over limit, then saves it after shrinking the font', () => {
    const saved: Array<Record<string, unknown>> = []
    render(<Harness onSave={(config) => saved.push(config)} />)

    const longText = 'a'.repeat(50)
    fireEvent.change(screen.getByLabelText('Marquee lines'), { target: { value: longText } })
    expect(screen.getByText(/Text is too long/)).toBeTruthy()
    expect((screen.getByText('Save') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByText('Save'))
    expect(saved).toHaveLength(0)

    fireEvent.click(screen.getByText('Shrink font'))
    expect(screen.queryByText(/Text is too long/)).toBeNull()
    expect((screen.getByLabelText('Marquee lines') as HTMLTextAreaElement).value).toBe(longText)
    expect((screen.getByText('Save') as HTMLButtonElement).disabled).toBe(false)

    fireEvent.click(screen.getByText('Save'))
    expect(saved.at(-1)?.lines).toEqual([longText])
    expect((saved.at(-1)?.strip as { lengthPx: number }).lengthPx).toBe(10_000)
  })

  it('clears the stale color error when a valid cycle list replaces an invalid one', () => {
    const onChange = vi.fn()
    render(<ColorHarness onChange={onChange} />)

    const colors = (count: number) => Array.from({ length: count }, (_, index) => `#00000${index}`).join('\n')
    fireEvent.change(screen.getByLabelText('Colours'), { target: { value: colors(9) } })
    expect(screen.getByText(/Use between 1 and 8 entries/)).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Colours'), { target: { value: colors(8) } })
    expect(screen.queryByText(/Use between 1 and 8 entries/)).toBeNull()
    expect(onChange).toHaveBeenLastCalledWith(Array.from({ length: 8 }, (_, index) => `#00000${index}`))
  })

  it('remeasures committed lines on a font change while keeping an invalid draft and error', () => {
    const saved: Array<Record<string, unknown>> = []
    render(<Harness onSave={(config) => saved.push(config)} />)

    const invalidText = 'a'.repeat(301)
    fireEvent.change(screen.getByLabelText('Marquee lines'), { target: { value: invalidText } })
    expect(screen.getByText(/Each entry must be 300 characters or fewer/)).toBeTruthy()

    fireEvent.click(screen.getByText('Shrink font'))
    expect((screen.getByLabelText('Marquee lines') as HTMLTextAreaElement).value).toBe(invalidText)
    expect(screen.getByText(/Each entry must be 300 characters or fewer/)).toBeTruthy()

    fireEvent.click(screen.getByText('Save'))
    expect(saved.at(-1)?.lines).toEqual(['Hello'])
    expect((saved.at(-1)?.strip as { lengthPx: number }).lengthPx).toBe(1000)
  })
})
