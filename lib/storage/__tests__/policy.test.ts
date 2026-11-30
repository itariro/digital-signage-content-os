import { describe, it, expect, beforeEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  GIB,
  targetFreeBytes,
  dataDir,
  updateRoot,
  trashRoot,
  neverDeletePaths,
  isNeverDeletePath,
  RETENTION,
  BLEACHBIT_ALLOWLIST,
} from '../policy'
import { isDevelopmentOnly } from '../runtime-manifest'

describe('storage policy', () => {
  let root: string

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'mural-policy-'))
    process.env.FRAME_DATA_DIR = path.join(root, 'data')
    process.env.KIOSK_UPDATE_ROOT = path.join(root, 'updates')
    process.env.MURAL_STORAGE_ROOT = path.join(root, 'storage')
    process.env.DSCOS_APP_DIR = path.join(root, 'app')
    delete process.env.MURAL_TEST_TOTAL_BYTES
    delete process.env.MURAL_TEST_FREE_BYTES
  })

  it('targets 2 GiB on an 8 GiB filesystem and 20 percent below that', () => {
    expect(targetFreeBytes(8 * GIB)).toBe(2 * GIB)
    expect(targetFreeBytes(5 * GIB)).toBe(GIB)
  })

  it('resolves roots from runtime environment variables', () => {
    expect(dataDir()).toBe(path.join(root, 'data'))
    expect(updateRoot()).toBe(path.join(root, 'updates'))
    expect(trashRoot()).toBe(path.join(root, 'storage', 'trash'))
  })

  it('treats only exact critical paths and the app tree as never-delete', () => {
    const app = path.join(root, 'app')
    expect(neverDeletePaths()).toContain(app)
    expect(isNeverDeletePath(path.join(app, 'package.json'))).toBe(true)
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
})
