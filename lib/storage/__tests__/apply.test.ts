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

  it('removes planned candidates, keeps protected paths, and leaves the apply batch pending', async () => {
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
    const batches = fs.readdirSync(path.join(fixture.storageRoot, 'trash'))
    expect(batches).toHaveLength(1)
    expect(fs.existsSync(path.join(fixture.storageRoot, 'trash', batches[0], 'plan.json'))).toBe(true)
    expect(exec).toHaveBeenCalledWith('/test/bleachbit', ['--clean', 'apt.clean'])
  })

  it('keeps a pending trash batch when the free-space target is already met', async () => {
    const fixture = await seedStorageFixture(fs.mkdtempSync(path.join(os.tmpdir(), 'mural-apply-free-')))
    const batch = path.join(fixture.storageRoot, 'trash', 'pending-batch')
    fs.mkdirSync(batch, { recursive: true })
    fs.writeFileSync(path.join(batch, 'plan.json'), '{}')
    process.env.MURAL_TEST_TOTAL_BYTES = String(8 * 1024 ** 3)
    process.env.MURAL_TEST_FREE_BYTES = String(2 * 1024 ** 3)
    const exec: ExecFileFn = vi.fn(async () => ({ stdout: '', stderr: '' }))
    const plan = await buildGcPlan({ nowMs: fixture.nowMs, exec })
    expect(plan.candidates.some((candidate) => candidate.path === batch)).toBe(true)

    const result = await applyGc({ plan, nowMs: fixture.nowMs, exec })

    expect(result.exitCode).toBe(0)
    expect(fs.existsSync(path.join(batch, 'plan.json'))).toBe(true)
    expect(result.skipped).toEqual(expect.arrayContaining([{
      path: batch,
      reason: 'free-space target reached',
    }]))
  })

  it('keeps a pending trash batch omitted from an explicit plan', async () => {
    const fixture = await seedStorageFixture(fs.mkdtempSync(path.join(os.tmpdir(), 'mural-apply-explicit-')))
    const batch = path.join(fixture.storageRoot, 'trash', 'pending-batch')
    fs.mkdirSync(batch, { recursive: true })
    fs.writeFileSync(path.join(batch, 'plan.json'), '{}')
    process.env.MURAL_TEST_TOTAL_BYTES = String(8 * 1024 ** 3)
    process.env.MURAL_TEST_FREE_BYTES = '0'
    const exec: ExecFileFn = vi.fn(async () => ({ stdout: '', stderr: '' }))
    const fullPlan = await buildGcPlan({ nowMs: fixture.nowMs, exec })
    expect(fullPlan.candidates.some((candidate) => candidate.path === batch)).toBe(true)
    const plan = { ...fullPlan, candidates: fullPlan.candidates.filter((candidate) => candidate.path !== batch) }

    const result = await applyGc({ plan, nowMs: fixture.nowMs, exec })

    expect(result.exitCode).toBe(0)
    expect(fs.existsSync(path.join(batch, 'plan.json'))).toBe(true)
  })

  it('reports a disappeared candidate as a structured failure with exit code 3', async () => {
    const fixture = await seedStorageFixture(fs.mkdtempSync(path.join(os.tmpdir(), 'mural-apply-missing-')))
    process.env.MURAL_TEST_TOTAL_BYTES = String(8 * 1024 ** 3)
    process.env.MURAL_TEST_FREE_BYTES = '0'
    const exec: ExecFileFn = vi.fn(async () => ({ stdout: '', stderr: '' }))
    const plan = await buildGcPlan({ nowMs: fixture.nowMs, exec })
    const orphan = path.join(fixture.uploadsDir, 'orphan.png')
    expect(plan.candidates.some((candidate) => candidate.path === orphan)).toBe(true)
    fs.rmSync(orphan)

    const result = await applyGc({ plan, nowMs: fixture.nowMs, exec })

    expect(result.exitCode).toBe(3)
    expect(result.failures).toEqual(expect.arrayContaining([{
      path: orphan,
      reason: 'candidate disappeared',
    }]))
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
