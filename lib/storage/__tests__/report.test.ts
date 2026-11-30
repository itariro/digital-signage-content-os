import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { seedStorageFixture } from '../../../tests/fixtures/storage'
import { BLEACHBIT_ALLOWLIST, targetFreeBytes } from '../policy'
import { buildStorageReport } from '../report'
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

describe('storage report', () => {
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

  it('reports free space, roots, runtime bytes, BleachBit, and trash without writing', async () => {
    const fixture = await seedStorageFixture(fs.mkdtempSync(path.join(os.tmpdir(), 'mural-report-')))
    fs.mkdirSync(path.join(fixture.storageRoot, 'trash', 'old-batch'), { recursive: true })
    fs.writeFileSync(path.join(fixture.storageRoot, 'trash', 'old-batch', 'plan.json'), '{}')
    const exec: ExecFileFn = vi.fn(async (_file, args) => {
      if (args[0] === '--list-cleaners') return { stdout: 'apt.clean\nunknown.id\nsystem.tmp\n', stderr: '' }
      return { stdout: '', stderr: '' }
    })
    const before = fs.readdirSync(fixture.root)
    const report = await buildStorageReport({ exec })
    expect(report.freeBytes).toBeGreaterThanOrEqual(0)
    expect(report.totalBytes).toBeGreaterThan(0)
    expect(report.targetBytes).toBe(targetFreeBytes(report.totalBytes))
    expect(report.roots.map((root) => root.root)).toEqual(['app', 'updates', 'data', 'trash'])
    expect(report.roots.find((root) => root.root === 'updates')!.bytes).toBeGreaterThan(0)
    expect(report.runtime.path).toBe(fixture.appDir)
    expect(report.runtime.files).toBeGreaterThan(0)
    expect(report.bleachbit).toEqual({
      available: true,
      cleaners: ['apt.clean', 'system.tmp'],
      missingCleaners: ['apt.autoclean', 'system.rotated_logs', 'system.trash', 'thumbnails.cache'],
    })
    expect(report.trash).toHaveLength(1)
    expect(exec).toHaveBeenCalledTimes(1)
    expect(exec).toHaveBeenCalledWith(path.join(fixture.root, 'bin', 'bleachbit'), ['--list-cleaners'])
    expect(fs.readdirSync(fixture.root)).toEqual(before)
  })

  it('counts installed production node_modules in runtime usage', async () => {
    const fixture = await seedStorageFixture(fs.mkdtempSync(path.join(os.tmpdir(), 'mural-report-runtime-')))
    const exec: ExecFileFn = vi.fn(async () => ({ stdout: '', stderr: '' }))
    const before = await buildStorageReport({ exec })
    const dependency = path.join(fixture.appDir, 'node_modules', 'pkg', 'index.js')
    fs.mkdirSync(path.dirname(dependency), { recursive: true })
    fs.writeFileSync(dependency, 'x'.repeat(4096))

    const after = await buildStorageReport({ exec })

    expect(after.runtime.bytes - before.runtime.bytes).toBe(4096)
    expect(after.runtime.files - before.runtime.files).toBe(1)
    expect(after.runtime.excludedBytes).toBe(before.runtime.excludedBytes)
  })

  it('reports all allowlisted cleaners missing when discovery fails', async () => {
    const fixture = await seedStorageFixture(fs.mkdtempSync(path.join(os.tmpdir(), 'mural-report-unavailable-')))
    const exec: ExecFileFn = vi.fn(async () => {
      throw new Error('bleachbit not installed')
    })
    const before = fs.readdirSync(fixture.root)
    const report = await buildStorageReport({ exec })
    expect(report.bleachbit).toEqual({
      available: false,
      cleaners: [],
      missingCleaners: [...BLEACHBIT_ALLOWLIST],
    })
    expect(exec).toHaveBeenCalledTimes(1)
    expect(exec).toHaveBeenCalledWith(path.join(fixture.root, 'bin', 'bleachbit'), ['--list-cleaners'])
    expect(fs.readdirSync(fixture.root)).toEqual(before)
  })
})
