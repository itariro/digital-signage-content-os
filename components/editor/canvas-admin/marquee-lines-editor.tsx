'use client'

import { useEffect, useRef, useState } from 'react'
import { EditorButton } from '@/components/editor/controls'
import { FieldError } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'
import { withMeasuredStrip } from '@/lib/canvas/measure-client'
import { MAX_MARQUEE_STRIP_AUTHORING_PX } from '@/lib/canvas/schema'
import type { MarqueeConfig, MarqueeStrip } from '@/lib/types'

type ConfigObject = Record<string, unknown>

function parseLines(next: string): string[] {
  return next.split('\n').map((line) => line.trim()).filter(Boolean)
}

export function MarqueeLinesEditor({
  config,
  value,
  maxLines,
  maxLength,
  colorMode = false,
  onChange,
}: {
  config: ConfigObject
  value: string[]
  maxLines: number
  maxLength: number
  colorMode?: boolean
  onChange: (value: string[], strip?: MarqueeStrip | null) => void
}) {
  const [draft, setDraft] = useState(value.join('\n'))
  const [error, setError] = useState<string | null>(null)
  const style = (config.style ?? {}) as ConfigObject
  const measureKey = colorMode
    ? ''
    : JSON.stringify([
        config.layout,
        config.separator,
        config.fontSize,
        config.lineHeight,
        style.fontFamily,
        style.fontWeight,
      ])
  const previousKey = useRef(measureKey)

  function emit(lines: string[]) {
    if (colorMode) {
      setError(null)
      onChange(lines)
      return
    }
    try {
      const measured = withMeasuredStrip({ ...config, lines } as MarqueeConfig)
      const strip = (measured as { strip?: MarqueeStrip }).strip ?? null
      if (strip && strip.lengthPx > MAX_MARQUEE_STRIP_AUTHORING_PX) {
        setError(`Text is too long (${Math.round(strip.lengthPx)} px, limit ${MAX_MARQUEE_STRIP_AUTHORING_PX} px). Use fewer lines, shorter text or a smaller font.`)
      } else {
        setError(null)
      }
      // Keep the text in the album draft even while over limit so Save cannot
      // silently keep an older value after a later font change makes it fit.
      onChange(lines, strip)
    } catch {
      setError('Could not measure marquee text. Try again.')
    }
  }

  function refreshCommitted(lines: string[]) {
    try {
      const measured = withMeasuredStrip({ ...config, lines } as MarqueeConfig)
      const strip = (measured as { strip?: MarqueeStrip }).strip ?? null
      onChange(lines, strip)
    } catch {
      // Keep the current draft, error and strip.
    }
  }

  function commit(next: string) {
    setDraft(next)
    const lines = parseLines(next)
    if (lines.length === 0 || lines.length > maxLines) {
      setError(`Use between 1 and ${maxLines} entries`)
      return
    }
    if (lines.some((line) => line.length > maxLength)) {
      setError(`Each entry must be ${maxLength} characters or fewer`)
      return
    }
    emit(lines)
  }

  useEffect(() => {
    if (previousKey.current === measureKey) return
    previousKey.current = measureKey
    if (colorMode) return
    const draftLines = parseLines(draft)
    const draftInvalid = draftLines.length === 0
      || draftLines.length > maxLines
      || draftLines.some((line) => line.length > maxLength)
      || JSON.stringify(draftLines) !== JSON.stringify(value)
    if (!draftInvalid) {
      emit(draftLines)
      return
    }
    if (value.length === 0 || value.length > maxLines || value.some((line) => line.length > maxLength)) return
    refreshCommitted(value)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measureKey])

  return (
    <div className="flex flex-col gap-2">
      <Textarea
        aria-label={colorMode ? 'Colours' : 'Marquee lines'}
        rows={Math.min(12, Math.max(3, value.length + 1))}
        maxLength={maxLength * maxLines}
        value={draft}
        onChange={(e) => commit(e.target.value)}
        className="min-h-20 font-mono text-xs"
      />
      {error && <FieldError className="text-[11px]">{error}</FieldError>}
      <p className="text-[11px] text-muted-foreground">
        {value.length}/{maxLines} entries. Strip measurements are written to config on save.
      </p>
      <EditorButton
        type="button"
        variant="quiet"
        size="sm"
        className="h-7 self-start px-2 text-xs"
        onClick={() => {
          setDraft('')
          setError(null)
          onChange([], null)
        }}
      >
        Clear
      </EditorButton>
    </div>
  )
}
