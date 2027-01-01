import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'

const modeState = vi.hoisted(() => ({ value: 'sqlite' as 'sqlite' | 'postgres' }))

vi.mock('@/lib/db/mode', () => ({ getDatabaseMode: () => modeState.value }))

vi.mock('@/lib/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/db')>()
  const { getSqliteDb } = await import('@/lib/db/sqlite')
  return { ...actual, getDb: () => getSqliteDb() }
})

vi.mock('@/lib/db/tables', async () => {
  const schema = await import('@/lib/db/schema.sqlite')
  return { getTables: () => schema }
})

vi.mock('@/lib/weather', () => ({ fetchWeather: vi.fn().mockResolvedValue(undefined) }))

const env = process.env as Record<string, string | undefined>
const originalNodeEnv = env.NODE_ENV

beforeAll(() => {
  delete env.DATABASE_URL
  delete env.INSTANCE_ID
  env.FRAME_DB_PATH = ':memory:'
  env.FRAME_DATA_DIR = '/tmp/scratchpad/hosted-auth-routes'
})

afterAll(() => {
  if (originalNodeEnv === undefined) delete env.NODE_ENV
  else env.NODE_ENV = originalNodeEnv
})

beforeEach(async () => {
  modeState.value = 'sqlite'
  env.NODE_ENV = 'production'
  env.CONSOLE_ADMIN_TOKEN = 'hosted-admin'
  const { resetSqliteDb } = await import('@/lib/db/sqlite')
  resetSqliteDb()
  const { resetStoreCache } = await import('@/lib/store')
  resetStoreCache()
  const { runMigrations } = await import('@/lib/db/migrate')
  await runMigrations()
})

afterEach(() => {
  modeState.value = 'sqlite'
  delete env.CONSOLE_ADMIN_TOKEN
})

const baseStore = {
  activeId: 'l1',
  layouts: [
    {
      id: 'l1',
      name: 'Default',
      createdAt: '2026-12-29T00:00:00.000Z',
      updatedAt: '2026-12-29T00:00:00.000Z',
      widgets: [],
      settings: {
        resolution: '1080x1920',
        background: '',
        dim: 0,
        locationName: '',
        lat: 0,
        lon: 0,
        units: 'metric',
        snap: true,
        gridSize: 20,
        albumId: null,
      },
    },
    {
      id: 'l2',
      name: 'Second',
      createdAt: '2026-12-29T00:00:00.000Z',
      updatedAt: '2026-12-29T00:00:00.000Z',
      widgets: [],
      settings: {
        resolution: '1080x1920',
        background: '',
        dim: 0,
        locationName: '',
        lat: 0,
        lon: 0,
        units: 'metric',
        snap: true,
        gridSize: 20,
        albumId: null,
      },
    },
  ],
  albums: [],
  presets: [],
  customFonts: [],
  schedule: {
    enabled: false,
    rules: [],
    night: { enabled: false, start: '22:00', end: '06:00', brightness: 50, warmth: 0, hideSeconds: false },
  },
  experiences: { enabled: false, rules: [], settings: { schoolHolidays: [] } },
}

async function seedFrame(
  identifier: string,
  options: { enrolled?: boolean; screenWidthMm?: number | null; screenHeightMm?: number | null } = {},
) {
  const { getDb } = await import('@/lib/db')
  const { getTables } = await import('@/lib/db/tables')
  const db = getDb()
  const tables = getTables()
  const now = new Date()
  if (options.enrolled) {
    await db.insert(tables.instances).values({ id: identifier, createdAt: now, lastSeenAt: now })
  }
  await db.insert(tables.frameDocuments).values({
    id: nanoid(10),
    identifier,
    name: `Frame ${identifier}`,
    data: structuredClone(baseStore),
    createdAt: now,
    updatedAt: now,
    revision: 4,
    screenWidthMm: options.screenWidthMm ?? 344,
    screenHeightMm: options.screenHeightMm ?? 193,
  })
}

function req(
  url: string,
  options: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
) {
  return new NextRequest(url, {
    method: options.method ?? 'GET',
    headers: {
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  })
}

describe('hosted frame directory and display reads', () => {
  it('requires an operator to list frames in postgres mode', async () => {
    modeState.value = 'postgres'
    const { GET } = await import('@/app/api/frames/route')
    expect((await GET()).status).toBe(401)
    expect((await GET(req('http://localhost/api/frames'))).status).toBe(401)
    expect(
      (await GET(req('http://localhost/api/frames', { headers: { 'x-admin-token': 'wrong' } }))).status,
    ).toBe(401)
  })

  it('lists frames with hosted display URLs only for a signed-in operator', async () => {
    await seedFrame('frame-a', { enrolled: true })
    await seedFrame('frame-b')
    modeState.value = 'postgres'
    const { GET } = await import('@/app/api/frames/route')
    const response = await GET(req('http://localhost/api/frames', { headers: { 'x-admin-token': 'hosted-admin' } }))
    expect(response.status).toBe(200)
    const body = await response.json()
    const frameA = body.find((frame: { id: string }) => frame.id === 'frame-a')
    const frameB = body.find((frame: { id: string }) => frame.id === 'frame-b')
    expect(frameA.type).toBe('physical')
    expect(frameB.type).toBe('virtual')
    expect(frameA.hosted).toBe(true)
    expect(frameA.displayKey).toEqual(expect.any(String))
    expect(frameA.displayUrl).toBeUndefined()
    expect(frameB.displayUrl).toBeUndefined()
    expect(frameA.timezone).toBe('UTC')
    expect(frameA.hostTimezone).toBeNull()
  })

  it('issues a fresh single-use setup link at the point of use', async () => {
    await seedFrame('frame-a', { enrolled: true })
    modeState.value = 'postgres'
    const { GET } = await import('@/app/api/frames/display-link/route')
    const unauthorized = await GET(req('http://localhost/api/frames/display-link?frame=frame-a'))
    expect(unauthorized.status).toBe(401)
    const first = await GET(
      req('http://localhost/api/frames/display-link?frame=frame-a', {
        headers: { 'x-admin-token': 'hosted-admin' },
      }),
    )
    expect(first.status).toBe(200)
    const firstBody = await first.json()
    expect(firstBody.displayUrl).toContain('/frame/frame-a?setup=')
    expect(firstBody.displayUrl).not.toContain('key=')
    const second = await GET(
      req('http://localhost/api/frames/display-link?frame=frame-a', {
        headers: { 'x-admin-token': 'hosted-admin' },
      }),
    )
    const secondBody = await second.json()
    expect(secondBody.displayUrl).not.toBe(firstBody.displayUrl)
  })

  it('lets a session issued from the home display link poll after a later update', async () => {
    await seedFrame('home')
    modeState.value = 'postgres'
    const {
      consumeDisplaySetupToken,
      createDisplaySetupPath,
      displaySessionCookieName,
      issueDisplaySession,
    } = await import('@/lib/display-auth')
    const path = await createDisplaySetupPath('home')
    const setup = new URL(path, 'http://localhost').searchParams.get('setup') ?? ''
    expect(await consumeDisplaySetupToken('home', setup)).toBe(true)
    const session = await issueDisplaySession('home')
    const cookie = `${displaySessionCookieName('home')}=${session.token}`
    const { GET } = await import('@/app/api/display/state/route')
    const first = await GET(req('http://localhost/api/display/state?frame=home', { headers: { Cookie: cookie } }))
    expect(first.status).toBe(200)
    const { PUT } = await import('@/app/api/schedule/route')
    const updated = await PUT(
      new NextRequest('http://localhost/api/schedule?frame=home', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'x-admin-token': 'hosted-admin' },
        body: JSON.stringify({
          enabled: true,
          timezone: 'UTC',
          rules: [],
          night: { enabled: false, start: '22:00', end: '06:00', brightness: 50, warmth: 0, hideSeconds: false },
        }),
      }),
    )
    expect(updated.status).toBe(200)
    const second = await GET(req('http://localhost/api/display/state?frame=home', { headers: { Cookie: cookie } }))
    expect(second.status).toBe(200)
    expect((await second.json()).store.schedule.enabled).toBe(true)
  })

  it('scopes canvas state to the caller canvas members and selected columns', async () => {
    await seedFrame('frame-a', { screenWidthMm: 344, screenHeightMm: 193 })
    await seedFrame('frame-b', { screenWidthMm: 400, screenHeightMm: 225 })
    await seedFrame('frame-c', { screenWidthMm: 500, screenHeightMm: 281 })
    const { displayTokenForFrame } = await import('@/lib/display-auth')
    const { putCanvasState } = await import('@/lib/canvas/state-store')
    await putCanvasState('frame-a', {
      v: 1,
      active: {
        canvasId: 'wall-1',
        name: 'Wall',
        revision: 1,
        effectiveAt: 1,
        releaseAt: null,
        slotId: 's1',
        config: {
          arrangement: 'row',
          gap: 0,
          align: 'center',
          slots: [
            { id: 's1', frameId: 'frame-a', offset: { x: 0, y: 0 }, scale: 1 },
            { id: 's2', frameId: 'frame-b', offset: { x: 0, y: 0 }, scale: 1 },
          ],
          background: '#000000',
          markers: 'identify',
          notifications: 'suppress',
          nightMode: 'inherit',
          maxFps: 30,
        },
        album: { id: 'a1', name: 'Album', scenes: [], order: 'sequence', crossfadeMs: 400 },
      },
      pending: null,
      identify: null,
    })
    modeState.value = 'postgres'
    const { GET } = await import('@/app/api/canvas/state/route')
    const token = await displayTokenForFrame('frame-a')

    const unauthorized = await GET(req('http://localhost/api/canvas/state?frame=frame-a'))
    expect(unauthorized.status).toBe(401)
    expect(
      (await GET(req(`http://localhost/api/canvas/state?frame=frame-a&key=${encodeURIComponent(token)}`))).status,
    ).toBe(401)

    const response = await GET(
      req('http://localhost/api/canvas/state?frame=frame-a', { headers: { 'x-display-token': token } }),
    )
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.frames.map((frame: { id: string }) => frame.id).sort()).toEqual(['frame-a', 'frame-b'])
    expect(body.frames).not.toContainEqual(expect.objectContaining({ id: 'frame-c' }))
    for (const frame of body.frames) {
      expect(Object.keys(frame).sort()).toEqual(['id', 'screenHeightMm', 'screenWidthMm'])
    }
    expect(body.frame).toEqual({ id: 'frame-a', screenWidthMm: 344, screenHeightMm: 193 })
    expect(body.state.active.canvasId).toBe('wall-1')
  })

  it('records presence for a display request but not for an operator request', async () => {
    await seedFrame('frame-a')
    await seedFrame('frame-c')
    const { displayTokenForFrame } = await import('@/lib/display-auth')
    const { getDisplayPresence } = await import('@/lib/display-presence')
    modeState.value = 'postgres'
    const { GET } = await import('@/app/api/canvas/state/route')

    const operatorResponse = await GET(
      req('http://localhost/api/canvas/state?frame=frame-c', { headers: { 'x-admin-token': 'hosted-admin' } }),
    )
    expect(operatorResponse.status).toBe(200)
    expect(await getDisplayPresence('frame-c')).toBeNull()

    const token = await displayTokenForFrame('frame-c')
    const displayResponse = await GET(
      req('http://localhost/api/canvas/state?frame=frame-c', { headers: { 'x-display-token': token } }),
    )
    expect(displayResponse.status).toBe(200)
    expect((await getDisplayPresence('frame-c'))?.frameId).toBe('frame-c')
  })

  it('rejects display reads without credentials and accepts the signed display URL key', async () => {
    await seedFrame('frame-a')
    modeState.value = 'postgres'
    const { displayTokenForFrame } = await import('@/lib/display-auth')
    const storeRoute = await import('@/app/api/store/route')
    const displayRoute = await import('@/app/api/display/state/route')
    const token = await displayTokenForFrame('frame-a')
    expect((await storeRoute.GET(req('http://localhost/api/store?frame=frame-a'))).status).toBe(401)
    expect(
      (await displayRoute.GET(req('http://localhost/api/display/state?frame=frame-a'))).status,
    ).toBe(401)
    expect(
      (
        await displayRoute.GET(
          req('http://localhost/api/display/state?frame=frame-a', { headers: { 'x-display-token': token } }),
        )
      ).status,
    ).toBe(200)
  })

  it('increments the frame document revision on PATCH', async () => {
    await seedFrame('frame-a')
    modeState.value = 'postgres'
    const { PATCH } = await import('@/app/api/frames/route')
    const response = await PATCH(
      req('http://localhost/api/frames', {
        method: 'PATCH',
        headers: { 'x-admin-token': 'hosted-admin' },
        body: { id: 'frame-a', layoutId: 'l2', name: 'Renamed frame' },
      }),
    )
    expect(response.status).toBe(200)
    expect((await response.json()).activeId).toBe('l2')
    const { getDb } = await import('@/lib/db')
    const { getTables } = await import('@/lib/db/tables')
    const table = getTables().frameDocuments
    const [row] = await getDb().select().from(table).where(eq(table.identifier, 'frame-a'))
    expect(row.revision).toBe(5)
    expect((row.data as typeof baseStore).activeId).toBe('l2')
    expect(row.name).toBe('Renamed frame')
  })
})
