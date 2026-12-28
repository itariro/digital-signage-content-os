import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi, afterEach } from 'vitest'

vi.mock('@/lib/kiosk/updater', () => ({
  readInstallerVersion: () => '2.0',
  readUpdateState: () => ({ installedVersion: '0.10.0', lastBackup: null }),
}))

const env = process.env as Record<string, string | undefined>
const originalAppDir = env.DSCOS_APP_DIR

afterEach(() => {
  if (originalAppDir === undefined) delete env.DSCOS_APP_DIR
  else env.DSCOS_APP_DIR = originalAppDir
})

function writePackage(dir: string, relative: string, body: Record<string, unknown>) {
  const target = path.join(dir, relative)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, JSON.stringify(body))
}

describe('collectFrameTelemetry', () => {
  it('keeps the installed version separate from the remote release result', async () => {
    const { collectFrameTelemetry } = await import('@/lib/kiosk/telemetry')

    const telemetry = await collectFrameTelemetry()

    expect(telemetry.installerVersion).toBe('2.0')
    expect(telemetry.latestVersion).toBeNull()
    expect(telemetry.updateAvailable).toBe(false)
  })
})

describe('readPackageDependencies', () => {
  it('reports installed package versions instead of declared semver ranges', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frame-telemetry-'))
    writePackage(dir, 'package.json', {
      dependencies: {
        next: '^16.4.5',
        pg: '^8.23.1',
        zod: '^4.6.7',
        react: '^19.2.0',
      },
    })
    writePackage(dir, 'node_modules/next/package.json', { version: '16.4.5' })
    writePackage(dir, 'node_modules/pg/package.json', { version: '8.23.1' })
    writePackage(dir, 'node_modules/zod/package.json', { version: '4.6.7' })
    writePackage(dir, 'node_modules/react/package.json', { version: '19.2.0' })
    env.DSCOS_APP_DIR = dir

    const { readPackageDependencies } = await import('@/lib/kiosk/telemetry')
    const result = readPackageDependencies()

    expect(result.nextVersion).toBe('16.4.5')
    expect(result.dependencies).toEqual({
      react: '19.2.0',
      pg: '8.23.1',
      zod: '4.6.7',
    })
  })

  it('falls back to a cleaned declared version when node_modules is absent', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frame-telemetry-'))
    writePackage(dir, 'package.json', {
      dependencies: { next: '^16.4.5', pg: '~8.23.1' },
    })
    env.DSCOS_APP_DIR = dir

    const { readPackageDependencies } = await import('@/lib/kiosk/telemetry')
    const result = readPackageDependencies()

    expect(result.nextVersion).toBe('16.4.5')
    expect(result.dependencies).toEqual({ pg: '8.23.1' })
  })
})

describe('deriveSyncStatus', () => {
  it('reports conflicts instead of a clean success when conflicts are parked', async () => {
    const { deriveSyncStatus } = await import('@/lib/kiosk/telemetry')

    expect(deriveSyncStatus({ running: false, lastError: null, lastSyncAt: '2026-12-27T08:00:00.000Z', conflictCount: 2 })).toBe('conflicts')
    expect(deriveSyncStatus({ running: false, lastError: null, lastSyncAt: '2026-12-27T08:00:00.000Z', conflictCount: 0 })).toBe('success')
    expect(deriveSyncStatus({ running: false, lastError: 'boom', lastSyncAt: '2026-12-27T08:00:00.000Z', conflictCount: 2 })).toBe('error')
    expect(deriveSyncStatus({ running: true, lastError: null, lastSyncAt: null, conflictCount: 0 })).toBe('running')
    expect(deriveSyncStatus({ running: false, lastError: null, lastSyncAt: null, conflictCount: 0 })).toBe('idle')
  })
})
