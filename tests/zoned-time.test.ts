import { describe, expect, it } from 'vitest'
import { resolveOptionalTimezone } from '@/lib/zoned-time'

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
