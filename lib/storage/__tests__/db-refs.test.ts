import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { seedStorageFixture } from '../../../tests/fixtures/storage'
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
})
