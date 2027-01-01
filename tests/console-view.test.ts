import { describe, expect, it } from 'vitest'
import { consoleViewHref, toConsoleView } from '@/lib/console/view'

describe('console view URLs', () => {
  it('round-trips a frame and panel', () => {
    const href = consoleViewHref({ frameId: 'oculus-01', panel: 'schedule' })
    expect(href).toBe('/?frame=oculus-01&panel=schedule')
    const params = new URL(href, 'http://x').searchParams
    expect(toConsoleView(params.get('frame'), params.get('panel'))).toEqual({ frameId: 'oculus-01', panel: 'schedule' })
  })

  it('treats the bare path as the workspace and drops unknown panels', () => {
    expect(consoleViewHref({})).toBe('/')
    expect(toConsoleView(null, 'nope')).toEqual({ frameId: undefined, panel: undefined })
  })
})
