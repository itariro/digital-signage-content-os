import { describe, expect, it } from 'vitest'
import { frameHostTimezone, resolveOptionalTimezone } from '@/lib/zoned-time'

describe('resolveOptionalTimezone', () => {
  it('prefers a configured schedule timezone', () => {
    expect(resolveOptionalTimezone('America/New_York', 'Australia/Melbourne')).toBe('America/New_York')
  })

  it('falls back to the frame host timezone when no schedule timezone is set', () => {
    expect(resolveOptionalTimezone(undefined, 'Australia/Melbourne')).toBe('Australia/Melbourne')
  })

  it('returns undefined so callers keep browser-local time when neither is available', () => {
    expect(resolveOptionalTimezone(undefined, undefined)).toBeUndefined()
    expect(resolveOptionalTimezone('', '')).toBeUndefined()
  })
})

describe('frameHostTimezone', () => {
  it('only exposes the server timezone on a local sqlite frame host', () => {
    expect(frameHostTimezone('postgres')).toBeUndefined()
    expect(frameHostTimezone('sqlite')).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC')
  })

  it('keeps hosted screens on browser-local time unless an Experience timezone is configured', () => {
    expect(resolveOptionalTimezone(undefined, frameHostTimezone('postgres'))).toBeUndefined()
    expect(resolveOptionalTimezone('America/Los_Angeles', frameHostTimezone('postgres'))).toBe('America/Los_Angeles')
  })
})
