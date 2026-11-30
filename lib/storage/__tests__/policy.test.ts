import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  GIB,
  EIGHT_GB_CLASS_MIN_BYTES,
  targetFreeBytes,
  dataDir,
  updateRoot,
  trashRoot,
  trashRoots,
  trashForCandidate,
  neverDeletePaths,
  isNeverDeletePath,
  RETENTION,
  BLEACHBIT_ALLOWLIST,
} from '../policy'
import { filesystemStats } from '../fs-utils'
import { isDevelopmentOnly } from '../runtime-manifest'

const ENV_KEYS = [
  'FRAME_DATA_DIR',
  'KIOSK_UPDATE_ROOT',
  'MURAL_STORAGE_ROOT',
  'DSCOS_APP_DIR',
  'MURAL_TEST_TOTAL_BYTES',
  'MURAL_TEST_FREE_BYTES',
] as const

describe('storage policy', () => {
  let root: string
  let originalEnv: Record<string, string | undefined> = {}

  beforeEach(() => {
    for (const key of ENV_KEYS) originalEnv[key] = process.env[key]
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'mural-policy-'))
    process.env.FRAME_DATA_DIR = path.join(root, 'data')
    process.env.KIOSK_UPDATE_ROOT = path.join(root, 'updates')
    process.env.MURAL_STORAGE_ROOT = path.join(root, 'storage')
    process.env.DSCOS_APP_DIR = path.join(root, 'app')
    delete process.env.MURAL_TEST_TOTAL_BYTES
    delete process.env.MURAL_TEST_FREE_BYTES
  })

  afterEach(() => {
    for (const key of ENV_KEYS) {
      const value = originalEnv[key]
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    if (root) fs.rmSync(root, { recursive: true, force: true })
  })

  it('targets 2 GiB on 8 GB device class filesystems and 20 percent below that', () => {
    expect(EIGHT_GB_CLASS_MIN_BYTES).toBe(7 * GIB)
    expect(targetFreeBytes(8 * GIB)).toBe(2 * GIB)
    expect(targetFreeBytes(5 * GIB)).toBe(GIB)
    expect(targetFreeBytes(8 * 1000 ** 3)).toBe(2 * GIB)
    expect(targetFreeBytes(7.45 * GIB)).toBe(2 * GIB)
    expect(targetFreeBytes(7 * GIB - 1)).toBe(Math.floor((7 * GIB - 1) * 0.2))
    expect(targetFreeBytes(4 * 1000 ** 3)).toBe(Math.floor(4 * 1000 ** 3 * 0.2))
  })

  it('resolves roots from runtime environment variables', () => {
    expect(dataDir()).toBe(path.join(root, 'data'))
    expect(updateRoot()).toBe(path.join(root, 'updates'))
    expect(trashRoot()).toBe(path.join(root, 'storage', 'trash'))
  })

  it('offers a data-side trash root and routes candidates to their own filesystem', () => {
    const updateTrash = path.join(root, 'storage', 'trash')
    const dataTrash = path.join(root, 'data', '.mural-trash')
    expect(trashRoots()).toEqual([updateTrash, dataTrash])
    expect(trashForCandidate(path.join(root, 'data', 'uploads', 'orphan.png'), 'data')).toBe(dataTrash)
    expect(trashForCandidate(path.join(root, 'updates', 'staging', '0.9.0'), 'updates')).toBe(updateTrash)
    expect(trashForCandidate(path.join(dataTrash, 'old-batch'), 'trash')).toBe(dataTrash)
  })

  it('treats only exact critical paths and the app tree as never-delete', () => {
    const app = path.join(root, 'app')
    fs.mkdirSync(app, { recursive: true })
    const protectedFile = path.join(app, 'package.json')
    fs.writeFileSync(protectedFile, '{}')
    const link = path.join(root, 'app-package-link')
    fs.symlinkSync(protectedFile, link)

    expect(neverDeletePaths()).toContain(app)
    expect(isNeverDeletePath(protectedFile)).toBe(true)
    expect(isNeverDeletePath(link)).toBe(true)
    expect(isNeverDeletePath(`${app}-old`)).toBe(false)
    expect(isNeverDeletePath(path.join(root, 'updates', 'backup', '1.0.0'))).toBe(false)
  })

  it('uses the approved retention windows and BleachBit allowlist', () => {
    expect(RETENTION).toEqual({
      runtimeSnapshotDays: 7,
      dbBackups: 3,
      historyDays: 7,
      orphanDays: 30,
      appBackups: 1,
    })
    expect(BLEACHBIT_ALLOWLIST).toEqual([
      'apt.clean',
      'apt.autoclean',
      'system.tmp',
      'system.rotated_logs',
      'system.trash',
      'thumbnails.cache',
    ])
  })

  it('marks only development-only runtime files for exclusion', () => {
    expect(isDevelopmentOnly('docs/kiosk-cli.md')).toBe(true)
    expect(isDevelopmentOnly('tests/x.test.ts')).toBe(true)
    expect(isDevelopmentOnly('lib/a/b/__tests__/x.ts')).toBe(true)
    expect(isDevelopmentOnly('lib/x.js.map')).toBe(true)
    expect(isDevelopmentOnly('lib/kiosk/cli.ts')).toBe(false)
    expect(isDevelopmentOnly('.next/BUILD_ID')).toBe(false)
    expect(isDevelopmentOnly('install-kiosk.sh')).toBe(false)
  })

  it('ignores malformed filesystem test overrides', () => {
    process.env.MURAL_TEST_TOTAL_BYTES = 'not-a-number'
    process.env.MURAL_TEST_FREE_BYTES = 'also-invalid'

    const stats = filesystemStats(root)

    expect(Number.isFinite(stats.totalBytes)).toBe(true)
    expect(stats.totalBytes).toBeGreaterThan(0)
    expect(Number.isFinite(stats.freeBytes)).toBe(true)
    expect(stats.freeBytes).toBeGreaterThanOrEqual(0)
  })
})
