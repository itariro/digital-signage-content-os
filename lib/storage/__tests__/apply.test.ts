import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { seedStorageFixture } from '../../../tests/fixtures/storage'
import { buildGcPlan } from '../plan'
import { applyGc } from '../apply'
import { acquireUpdateLock, lockFile } from '../../kiosk/updater'
import type { ExecFileFn } from '../os-cleanup'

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

describe('storage apply', () => {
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

  it('removes planned candidates, keeps protected paths, and clears trash', async () => {
    const fixture = await seedStorageFixture(fs.mkdtempSync(path.join(os.tmpdir(), 'mural-apply-')))
    process.env.MURAL_BLEACHBIT_BIN = '/test/bleachbit'
    process.env.MURAL_TEST_TOTAL_BYTES = String(8 * 1024 ** 3)
    process.env.MURAL_TEST_FREE_BYTES = '0'
    const exec: ExecFileFn = vi.fn(async (_file, args) => {
      if (args[0] === '--list-cleaners') return { stdout: 'apt.clean\n', stderr: '' }
      if (args[0] === '--preview') return { stdout: 'Preview: 1MB\n', stderr: '' }
      if (args[0] === '--clean') return { stdout: 'cleaned\n', stderr: '' }
      return { stdout: '', stderr: '' }
    })
    const plan = await buildGcPlan({ nowMs: fixture.nowMs, exec })
    const result = await applyGc({ plan, nowMs: fixture.nowMs, exec })

    expect(result.removedBytes).toBeGreaterThan(0)
    expect(result.bleachbitCleaners).toContain('apt.clean')
    expect(fs.existsSync(path.join(fixture.updateRoot, 'staging', '0.9.0'))).toBe(false)
    expect(fs.existsSync(path.join(fixture.uploadsDir, 'orphan.png'))).toBe(false)
    expect(fs.existsSync(path.join(fixture.uploadsDir, 'referenced.png'))).toBe(true)
    expect(fs.existsSync(path.join(fixture.updateRoot, 'backup', '1.0.0'))).toBe(true)
    expect(fs.existsSync(path.join(fixture.appDir, 'package.json'))).toBe(true)
    expect(fs.readdirSync(path.join(fixture.storageRoot, 'trash'))).toEqual([])
    expect(exec).toHaveBeenCalledWith('/test/bleachbit', ['--clean', 'apt.clean'])
  })

  it('refuses to run while the update lock is held', async () => {
    const fixture = await seedStorageFixture(fs.mkdtempSync(path.join(os.tmpdir(), 'mural-apply-lock-')))
    const lock = await acquireUpdateLock(lockFile())
    expect(lock).not.toBeNull()
    await expect(applyGc({ nowMs: fixture.nowMs })).rejects.toThrow(/could not acquire update lock/)
    expect(fs.existsSync(path.join(fixture.updateRoot, 'staging', '0.9.0'))).toBe(true)
    lock!.release()
  }, 35_000)
})
