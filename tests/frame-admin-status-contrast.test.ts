import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(path.join(__dirname, '..', 'app/globals.css'), 'utf8')

function tokens(selector: RegExp): Record<string, string> {
  const block = selector.exec(css)
  if (!block) throw new Error(`missing token block ${selector}`)
  return Object.fromEntries(
    [...block[1].matchAll(/(--[\w-]+):\s*(#[0-9a-fA-F]{6})/g)].map((match) => [match[1], match[2]]),
  )
}

function rgb(hex: string): number[] {
  const value = hex.replace('#', '')
  return [0, 2, 4].map((offset) => parseInt(value.slice(offset, offset + 2), 16))
}

function luminance(channels: number[]): number {
  const linear = channels.map((channel) => {
    const scaled = channel / 255
    return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
}

function contrast(foreground: number[], background: number[]): number {
  const lighter = Math.max(luminance(foreground), luminance(background))
  const darker = Math.min(luminance(foreground), luminance(background))
  return (lighter + 0.05) / (darker + 0.05)
}

function tint(foreground: number[], surface: number[], alpha: number): number[] {
  return foreground.map((channel, index) => Math.round(channel * alpha + surface[index] * (1 - alpha)))
}

const TONES = ['--success', '--warning', '--destructive', '--primary'] as const

describe('fleet status badge contrast', () => {
  it.each([
    ['light', /:root,\s*\.light\s*\{([^}]*)\}/],
    ['dark', /\.dark\s*\{([^}]*)\}/],
  ])('keeps every %s status tone at 4.5:1 or better on tinted badge backgrounds', (_mode, selector) => {
    const palette = tokens(selector)
    for (const surfaceToken of ['--card', '--sidebar']) {
      const surface = rgb(palette[surfaceToken])
      for (const tone of TONES) {
        const foreground = rgb(palette[tone])
        const badgeBackground = tint(foreground, surface, 0.1)
        expect(contrast(foreground, badgeBackground), `${tone} on bg-${tone.slice(2)}/10 over ${surfaceToken}`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })
})
