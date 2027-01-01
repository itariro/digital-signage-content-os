import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nanoid } from 'nanoid'

vi.hoisted(() => {
  const env = process.env as Record<string, string | undefined>
  delete env.FRAME_MODE
  delete env.DATABASE_URL
  delete env.INSTANCE_ID
  env.FRAME_DB_PATH = ':memory:'
  env.FRAME_DATA_DIR = '/tmp/scratchpad/frame-directory-api'
})

const store = {
  activeId: null,
  layouts: [],
  albums: [],
  presets: [],
  customFonts: [],
  schedule: { enabled: false, rules: [], night: { enabled: false, start: '22:00', end: '06:00', brightness: 50, warmth: 0, hideSeconds: false } },
  experiences: { enabled: false, rules: [], settings: { schoolHolidays: [] } },
}

async function freshDb() {
  const { resetSqliteDb } = await import('@/lib/db/sqlite')
  resetSqliteDb()
  const { resetStoreCache } = await import('@/lib/store')
  resetStoreCache()
  const { runMigrations } = await import('@/lib/db/migrate')
  await runMigrations()
}

async function addDocument(identifier: string, name = identifier) {
  const { getDb } = await import('@/lib/db')
  const { getTables } = await import('@/lib/db/tables')
  const now = new Date()
  await getDb().insert(getTables().frameDocuments).values({
    id: nanoid(10),
    identifier,
    name,
    data: structuredClone(store),
    createdAt: now,
    updatedAt: now,
  })
}

async function getFrames() {
  const { GET } = await import('@/app/api/frames/route')
  const response = await GET()
  return (await response.json()) as Array<{
    id: string
    type: string
    needsAttention?: string
  }>
}

describe('GET /api/frames directory reconciliation', () => {
  beforeEach(freshDb)

  it('classifies local, virtual, pending and checked-in frames and includes attention records', async () => {
    const { getDb } = await import('@/lib/db')
    const { getTables } = await import('@/lib/db/tables')
    const now = new Date()
    await addDocument('home', 'This frame')
    await addDocument('physical', 'Lobby')
    await addDocument('pending', 'Kitchen')
    await addDocument('virtual', 'Preview')
    await addDocument('revoked', 'Former device')
    await getDb().insert(getTables().instances).values([
      { id: 'physical', deviceTokenHash: 'token-hash', createdAt: now, lastSeenAt: now },
      { id: 'pending', deviceTokenHash: null, createdAt: now },
      { id: 'missing', deviceTokenHash: 'token-hash', createdAt: now, lastSeenAt: now },
    ])
    const { setFrameKind } = await import('@/lib/frame-identity')
    await setFrameKind('virtual', 'virtual')
    await setFrameKind('revoked', 'revoked')

    const frames = await getFrames()
    expect(frames.find((frame) => frame.id === 'home')?.type).toBe('local')
    expect(frames.find((frame) => frame.id === 'physical')?.type).toBe('physical')
    expect(frames.find((frame) => frame.id === 'pending')?.type).toBe('pending')
    expect(frames.find((frame) => frame.id === 'virtual')?.type).toBe('virtual')
    expect(frames.find((frame) => frame.id === 'revoked')).toMatchObject({ needsAttention: 'revoked' })
    expect(frames.find((frame) => frame.id === 'missing')).toMatchObject({
      type: 'physical',
      needsAttention: 'missing-document',
    })
  })

  it('repairs an enrollment that has no frame document without marking it virtual', async () => {
    await addDocument('home', 'This frame')
    const { getDb } = await import('@/lib/db')
    const { getTables } = await import('@/lib/db/tables')
    const now = new Date()
    await getDb().insert(getTables().instances).values({
      id: 'missing',
      deviceTokenHash: 'token-hash',
      createdAt: now,
      lastSeenAt: now,
    })

    const { POST } = await import('@/app/api/frames/route')
    const response = await POST(new Request('http://localhost/api/frames', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'missing', name: 'Repaired frame' }),
    }))
    expect(response.status).toBe(201)
    expect((await getFrames()).find((frame) => frame.id === 'missing')).toMatchObject({
      type: 'physical',
    })
    expect((await getFrames()).find((frame) => frame.id === 'missing')?.needsAttention).toBeUndefined()
  })
})
