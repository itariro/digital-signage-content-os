import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { seedStorageFixture } from '../../../tests/fixtures/storage'
import { getSqliteRaw, getSqliteReadOnly, resetSqliteDb } from '../../db/sqlite'
import type { ExecFileFn } from '../os-cleanup'
import { buildGcPlan } from '../plan'
import {
  countExpiredCanvasState,
  countOldHistory,
  deleteExpiredCanvasState,
  deleteOldHistory,
  readStorageDbRefs,
} from '../db-refs'

const fixtureEnvKeys = [
  'FRAME_MODE',
  'DATABASE_URL',
  'FRAME_DATA_DIR',
  'FRAME_DB_PATH',
  'KIOSK_UPDATE_ROOT',
  'KIOSK_UPDATE_STATE',
  'DSCOS_APP_DIR',
  'MURAL_STORAGE_ROOT',
  'MURAL_BLEACHBIT_BIN',
  'MURAL_TEST_TOTAL_BYTES',
  'MURAL_TEST_FREE_BYTES',
] as const

describe('storage db refs', () => {
  let savedEnv: Record<string, string | undefined> = {}

  beforeEach(() => {
    savedEnv = {}
    for (const key of fixtureEnvKeys) savedEnv[key] = process.env[key]
  })

  afterEach(() => {
    for (const key of fixtureEnvKeys) {
      const value = savedEnv[key]
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })

  it('reads referenced uploads, media, assets, and canvas hashes', async () => {
    const fixture = await seedStorageFixture(fs.mkdtempSync(path.join(os.tmpdir(), 'mural-dbre-')))
    const refs = readStorageDbRefs()
    expect(refs).not.toBeNull()
    expect(refs!.uploadNames.has('referenced.png')).toBe(true)
    expect(refs!.mediaNames.has('referenced.png')).toBe(true)
    expect(refs!.assetIds.has('asset-1')).toBe(true)
    expect(refs!.canvasHashes.has('c'.repeat(64))).toBe(true)
    expect(refs!.uploadNames.has('orphan.png')).toBe(false)
    expect(fs.existsSync(path.join(fixture.uploadsDir, 'referenced.png'))).toBe(true)
  })

  it('counts and deletes expired DB rows only', async () => {
    await seedStorageFixture(fs.mkdtempSync(path.join(os.tmpdir(), 'mural-dbre-del-')))
    const cutoff = Date.now() - 7 * 86_400_000
    expect(countOldHistory(cutoff)).toBe(1)
    expect(countExpiredCanvasState(Date.now())).toBe(1)
    expect(deleteOldHistory(cutoff)).toBe(1)
    expect(deleteExpiredCanvasState(Date.now())).toBe(1)
    expect(countOldHistory(cutoff)).toBe(0)
    expect(countExpiredCanvasState(Date.now())).toBe(0)
  })

  it('fails closed and plans no tier-2 orphans when the database is missing', async () => {
    const fixture = await seedStorageFixture(fs.mkdtempSync(path.join(os.tmpdir(), 'mural-dbre-missing-')))
    process.env.FRAME_DB_PATH = path.join(fixture.root, 'missing.db')
    resetSqliteDb()

    expect(readStorageDbRefs()).toBeNull()

    const exec: ExecFileFn = vi.fn(async () => ({ stdout: '', stderr: '' }))
    const plan = await buildGcPlan({ nowMs: fixture.nowMs, exec })
    expect(plan.candidates.some((candidate) => candidate.tier === 2)).toBe(false)
  })

  it('sees committed WAL-only rows without changing live frame.db files', async () => {
    const fixture = await seedStorageFixture(fs.mkdtempSync(path.join(os.tmpdir(), 'mural-dbre-wal-')))
    const dbPath = path.join(fixture.dataDir, 'frame.db')
    const walPath = `${dbPath}-wal`
    const snapshot = () => [dbPath, walPath, `${dbPath}-shm`]
      .filter((file) => fs.existsSync(file))
      .map((file) => ({ file, bytes: fs.readFileSync(file), mtimeMs: fs.statSync(file).mtimeMs }))

    resetSqliteDb()
    const raw = getSqliteRaw() as any
    // Move the seeded rows into the main file so only the new row is WAL-only.
    raw.pragma('wal_checkpoint(TRUNCATE)')
    raw.prepare(
      `INSERT INTO frame_documents
        (id, identifier, name, data, created_at, updated_at, revision, resolution_width, resolution_height)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'frame-wal',
      'wal-only',
      'WAL only',
      JSON.stringify({ image: '/api/uploads/wal-only.png' }),
      fixture.nowMs,
      fixture.nowMs,
      1,
      1,
      1,
    )

    expect(fs.readFileSync(walPath).includes(Buffer.from('wal-only.png'))).toBe(true)
    expect(fs.readFileSync(dbPath).includes(Buffer.from('wal-only.png'))).toBe(false)

    const beforeRead = snapshot()
    const refs = readStorageDbRefs()
    expect(refs).not.toBeNull()
    expect(refs!.uploadNames.has('wal-only.png')).toBe(true)
    expect(snapshot()).toEqual(beforeRead)
  })

  it('refreshes the cached read-only handle when the source fingerprint changes', async () => {
    await seedStorageFixture(fs.mkdtempSync(path.join(os.tmpdir(), 'mural-dbre-refresh-')))
    const first = getSqliteReadOnly()
    expect(first).not.toBeNull()
    expect(readStorageDbRefs()!.uploadNames.has('referenced.png')).toBe(true)

    const raw = getSqliteRaw() as any
    raw.prepare(
      `INSERT INTO frame_documents
        (id, identifier, name, data, created_at, updated_at, revision, resolution_width, resolution_height)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'frame-fresh',
      'fresh',
      'Fresh',
      JSON.stringify({ image: '/api/uploads/fresh.png' }),
      Date.now(),
      Date.now(),
      1,
      1,
      1,
    )

    const refs = readStorageDbRefs()
    expect(refs!.uploadNames.has('fresh.png')).toBe(true)
    expect(getSqliteReadOnly()).not.toBe(first)
  })
})
