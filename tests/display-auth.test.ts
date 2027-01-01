import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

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

const env = process.env as Record<string, string | undefined>
const originalNodeEnv = env.NODE_ENV

beforeAll(() => {
  delete env.DATABASE_URL
  delete env.INSTANCE_ID
  env.FRAME_DB_PATH = ':memory:'
  env.FRAME_DATA_DIR = '/tmp/scratchpad/display-auth'
})

afterAll(() => {
  if (originalNodeEnv === undefined) delete env.NODE_ENV
  else env.NODE_ENV = originalNodeEnv
})

beforeEach(async () => {
  modeState.value = 'sqlite'
  env.NODE_ENV = 'production'
  env.CONSOLE_ADMIN_TOKEN = 'admin-token'
  const { resetSqliteDb } = await import('@/lib/db/sqlite')
  resetSqliteDb()
  const { runMigrations } = await import('@/lib/db/migrate')
  await runMigrations()
})

afterEach(() => {
  modeState.value = 'sqlite'
  delete env.CONSOLE_ADMIN_TOKEN
})

async function seedDevice(frameId: string, token: string) {
  const { getDb } = await import('@/lib/db')
  const { getTables } = await import('@/lib/db/tables')
  const { hashToken } = await import('@/lib/sync/auth')
  await getDb().insert(getTables().instances).values({
    id: frameId,
    deviceTokenHash: hashToken(token),
    createdAt: new Date(),
  })
}

function request(url: string, headers: Record<string, string> = {}) {
  return new NextRequest(url, { headers })
}

async function exchangeSetup(frameId: string) {
  const { consumeDisplaySetupToken, createDisplaySetupPath, issueDisplaySession } = await import('@/lib/display-auth')
  const path = await createDisplaySetupPath(frameId)
  const setup = new URL(path, 'http://localhost').searchParams.get('setup') ?? ''
  expect(await consumeDisplaySetupToken(frameId, setup)).toBe(true)
  return issueDisplaySession(frameId)
}

describe('display authentication', () => {
  it('stays open in sqlite kiosk mode', async () => {
    const {
      authorizeDisplayOrOperator,
      displayAuthRequired,
      verifyDisplayAccess,
      verifyDisplayPageAccess,
    } = await import('@/lib/display-auth')
    expect(displayAuthRequired()).toBe(false)
    expect(await verifyDisplayAccess(request('http://localhost/api/store?frame=frame-a'), 'frame-a')).toBe(true)
    expect(await authorizeDisplayOrOperator(request('http://localhost/api/store?frame=frame-a'), 'frame-a')).toEqual({
      ok: true,
      display: true,
    })
    expect(await verifyDisplayPageAccess('frame-a')).toBe(true)
  })

  it('rejects missing credentials and reusable query tokens in hosted mode', async () => {
    modeState.value = 'postgres'
    const {
      authorizeDisplayOrOperator,
      displayAuthRequired,
      displayTokenForFrame,
      verifyDisplayAccess,
      verifyDisplayPageAccess,
    } = await import('@/lib/display-auth')
    expect(displayAuthRequired()).toBe(true)
    expect(await verifyDisplayAccess(request('http://localhost/api/store?frame=frame-a'), 'frame-a')).toBe(false)
    const tokenA = await displayTokenForFrame('frame-a')
    expect(await verifyDisplayAccess(request(`http://localhost/api/store?frame=frame-a&key=${tokenA}`), 'frame-a')).toBe(false)
    expect(await verifyDisplayAccess(request('http://localhost/api/store?frame=frame-a&key=bogus'), 'frame-a')).toBe(false)
    expect(await verifyDisplayPageAccess('frame-a', null)).toBe(false)
    expect(await authorizeDisplayOrOperator(request('http://localhost/api/store?frame=frame-a'), 'frame-a')).toEqual({
      ok: false,
      display: false,
    })
  })

  it('accepts the per-frame display token only in headers or bearer values', async () => {
    modeState.value = 'postgres'
    const { displayTokenForFrame, verifyDisplayAccess } = await import('@/lib/display-auth')
    const token = await displayTokenForFrame('frame-a')
    const tokenB = await displayTokenForFrame('frame-b')
    expect(await verifyDisplayAccess(request('http://localhost/api/store?frame=frame-a', { 'x-display-token': token }), 'frame-a')).toBe(true)
    expect(await verifyDisplayAccess(request('http://localhost/api/store?frame=frame-a', { Authorization: `Bearer ${token}` }), 'frame-a')).toBe(true)
    expect(await verifyDisplayAccess(request('http://localhost/api/store?frame=frame-a', { 'x-display-token': tokenB }), 'frame-a')).toBe(false)
    expect(await verifyDisplayAccess(request('http://localhost/api/store?frame=frame-a', { 'x-display-token': `${token}x` }), 'frame-a')).toBe(false)
  })

  it('exchanges a short-lived single-use setup link for an HttpOnly session cookie', async () => {
    modeState.value = 'postgres'
    const {
      DISPLAY_SETUP_TTL_MS,
      clearDisplaySession,
      consumeDisplaySetupToken,
      createDisplaySetupPath,
      displaySessionCookieName,
      displaySetupFromQuery,
      issueDisplaySession,
      verifyDisplayAccess,
      verifyDisplayPageAccess,
    } = await import('@/lib/display-auth')
    const now = Date.parse('2027-01-01T00:00:00.000Z')
    const path = await createDisplaySetupPath('frame-a', now)
    expect(path).toContain('/frame/frame-a?setup=')
    const setup = displaySetupFromQuery({ setup: new URL(path, 'http://localhost').searchParams.get('setup') ?? '' })
    expect(await consumeDisplaySetupToken('frame-a', setup, now + 5_000)).toBe(true)
    expect(await consumeDisplaySetupToken('frame-a', setup, now + 5_000)).toBe(false)
    const expiredPath = await createDisplaySetupPath('frame-b', now - DISPLAY_SETUP_TTL_MS - 1)
    const expired = new URL(expiredPath, 'http://localhost').searchParams.get('setup')
    expect(await consumeDisplaySetupToken('frame-b', expired, now)).toBe(false)

    const session = await issueDisplaySession('frame-a', now)
    const previewSession = await issueDisplaySession('frame-a', now + 1_000)
    const cookieHeader = `${displaySessionCookieName('frame-a')}=${encodeURIComponent(session.token)}`
    const previewCookie = `${displaySessionCookieName('frame-a')}=${encodeURIComponent(previewSession.token)}`
    expect(await verifyDisplayAccess(request('http://localhost/api/store?frame=frame-a', { Cookie: cookieHeader }), 'frame-a')).toBe(true)
    expect(await verifyDisplayAccess(request('http://localhost/api/store?frame=frame-a', { Cookie: previewCookie }), 'frame-a')).toBe(true)
    expect(await verifyDisplayPageAccess('frame-a', session.token)).toBe(true)
    expect(await verifyDisplayAccess(request('http://localhost/api/store?frame=frame-b', { Cookie: cookieHeader }), 'frame-b')).toBe(false)
    await clearDisplaySession('frame-a')
    expect(await verifyDisplayAccess(request('http://localhost/api/store?frame=frame-a', { Cookie: cookieHeader }), 'frame-a')).toBe(false)
    expect(await verifyDisplayAccess(request('http://localhost/api/store?frame=frame-a', { Cookie: previewCookie }), 'frame-a')).toBe(false)
  })

  it('accepts the frame device credential in hosted mode', async () => {
    modeState.value = 'postgres'
    await seedDevice('frame-dev', 'device-secret-token')
    const { verifyDisplayAccess } = await import('@/lib/display-auth')
    expect(
      await verifyDisplayAccess(
        request('http://localhost/api/store?frame=frame-dev', { Authorization: 'Bearer device-secret-token' }),
        'frame-dev',
      ),
    ).toBe(true)
    expect(
      await verifyDisplayAccess(
        request('http://localhost/api/store?frame=frame-dev', { 'x-display-token': 'device-secret-token' }),
        'frame-dev',
      ),
    ).toBe(true)
    expect(
      await verifyDisplayAccess(
        request('http://localhost/api/store?frame=frame-dev', { Authorization: 'Bearer wrong-token' }),
        'frame-dev',
      ),
    ).toBe(false)
    expect(
      await verifyDisplayAccess(
        request('http://localhost/api/store?frame=other-frame', { Authorization: 'Bearer device-secret-token' }),
        'other-frame',
      ),
    ).toBe(false)
  })

  it('lets a signed-in operator read frame content without counting as display presence', async () => {
    modeState.value = 'postgres'
    const { authorizeDisplayOrOperator } = await import('@/lib/display-auth')
    const operatorReq = request('http://localhost/api/store?frame=frame-a', { 'x-admin-token': 'admin-token' })
    expect(await authorizeDisplayOrOperator(operatorReq, 'frame-a')).toEqual({ ok: true, display: false })
    const session = await exchangeSetup('frame-a')
    const cookieReq = request('http://localhost/api/store?frame=frame-a', {
      Cookie: `mural_display_frame-a=${session.token}`,
    })
    expect(await authorizeDisplayOrOperator(cookieReq, 'frame-a')).toEqual({ ok: true, display: true })
    const wrongOperator = request('http://localhost/api/store?frame=frame-a', { 'x-admin-token': 'wrong' })
    expect(await authorizeDisplayOrOperator(wrongOperator, 'frame-a')).toEqual({ ok: false, display: false })
  })
})

describe('durable display presence', () => {
  it('records and throttles presence, and expires after the freshness window', async () => {
    const {
      DISPLAY_PRESENCE_FRESH_MS,
      getDisplayPresence,
      isDisplayPresent,
      recordDisplayPresence,
    } = await import('@/lib/display-presence')
    const start = Date.parse('2027-01-01T00:00:00.000Z')
    expect(await isDisplayPresent('virtual-a', start)).toBe(false)
    await recordDisplayPresence('virtual-a', { nowMs: start, userAgent: 'Test Browser' })
    const first = await getDisplayPresence('virtual-a')
    expect(first?.frameId).toBe('virtual-a')
    expect(first?.userAgent).toBe('Test Browser')
    expect(first?.firstSeenAt.getTime()).toBe(start)
    expect(first?.lastSeenAt.getTime()).toBe(start)
    expect(await isDisplayPresent('virtual-a', start + 1_000)).toBe(true)
    expect(await isDisplayPresent('virtual-a', start + DISPLAY_PRESENCE_FRESH_MS)).toBe(true)
    expect(await isDisplayPresent('virtual-a', start + DISPLAY_PRESENCE_FRESH_MS + 1)).toBe(false)

    // Writes within the throttle window keep the earlier timestamp.
    await recordDisplayPresence('virtual-a', { nowMs: start + 2_000, userAgent: 'Test Browser' })
    expect((await getDisplayPresence('virtual-a'))?.lastSeenAt.getTime()).toBe(start)

    await recordDisplayPresence('virtual-a', { nowMs: start + 6_000, userAgent: 'Test Browser' })
    const later = await getDisplayPresence('virtual-a')
    expect(later?.firstSeenAt.getTime()).toBe(start)
    expect(later?.lastSeenAt.getTime()).toBe(start + 6_000)
  })
})
