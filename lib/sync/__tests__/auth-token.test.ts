import { describe, expect, it } from 'vitest'
import { bearerToken } from '@/lib/sync/auth'

describe('bearerToken', () => {
  it('extracts and trims a bearer token', () => {
    expect(bearerToken(new Request('http://x', {
      headers: { Authorization: 'Bearer  device-token  ' },
    }))).toBe('device-token')
  })

  it('returns null for missing or non-bearer authorization', () => {
    expect(bearerToken(new Request('http://x'))).toBeNull()
    expect(bearerToken(new Request('http://x', {
      headers: { Authorization: 'Basic abc' },
    }))).toBeNull()
    expect(bearerToken(new Request('http://x', {
      headers: { Authorization: 'Bearer   ' },
    }))).toBeNull()
  })
})
