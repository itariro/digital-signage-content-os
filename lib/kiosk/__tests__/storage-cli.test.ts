import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { runCli } from '../cli'
import { acquireUpdateLock, lockFile } from '../updater'
import { seedStorageFixture } from '../../../tests/fixtures/storage'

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
  'MURAL_CLI_ENTRY',
  'KIOSK_CONFIG_PATH',
] as const

describe('mural storage CLI', () => {
  let root: string
  let savedEnv: Record<string, string | undefined> = {}

  beforeEach(async () => {
    savedEnv = {}
    for (const key of fixtureEnvKeys) savedEnv[key] = process.env[key]
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'mural-cli-'))
    await seedStorageFixture(root)
    process.env.MURAL_CLI_ENTRY = '1'
    process.env.MURAL_TEST_TOTAL_BYTES = String(8 * 1024 ** 3)
    process.env.MURAL_TEST_FREE_BYTES = '0'
    process.env.KIOSK_CONFIG_PATH = path.join(root, 'kiosk.conf')
    fs.writeFileSync(process.env.KIOSK_CONFIG_PATH, 'KIOSK_PORT=3000\n')
  })

  afterEach(() => {
    for (const key of fixtureEnvKeys) {
      const value = savedEnv[key]
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    fs.rmSync(root, { recursive: true, force: true })
  })

  it('reports storage as JSON', async () => {
    const result = await runCli(['storage', 'report', '--json'])
    expect(result.exitCode).toBe(0)
    const report = JSON.parse(result.stdout)
    expect(report.roots.map((entry: any) => entry.root)).toContain('updates')
    expect(report.bleachbit.cleaners).toEqual([])
    expect(report.bleachbit.missingCleaners.length).toBeGreaterThan(0)
  })

  it('reports missing cleaners in human output', async () => {
    const result = await runCli(['storage', 'report'])
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('missingCleaners')
    expect(result.stdout).toContain('apt.clean')
  })

  it('dry run exits 0 and writes nothing', async () => {
    const orphan = path.join(process.env.FRAME_DATA_DIR!, 'uploads', 'orphan.png')
    const result = await runCli(['storage', 'gc', '--dry-run', '--json'])
    expect(result.exitCode).toBe(0)
    expect(JSON.parse(result.stdout).candidates.length).toBeGreaterThan(0)
    expect(fs.existsSync(orphan)).toBe(true)
  })

  it('apply refuses without --yes', async () => {
    const result = await runCli(['storage', 'gc'])
    expect(result.exitCode).toBe(2)
    expect(result.stderr).toContain('--yes')
  })

  it('dry run human output reports missing cleaners and no estimates when BleachBit is absent', async () => {
    const result = await runCli(['storage', 'gc', '--dry-run'])
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('bleachbit missingCleaners:')
    expect(result.stdout).toContain('apt.clean')
    expect(result.stdout).not.toContain('BleachBit estimates')
  })

  it('dry run human output marks projected bytes as estimates when BleachBit is available', async () => {
    const bin = process.env.MURAL_BLEACHBIT_BIN!
    fs.mkdirSync(path.dirname(bin), { recursive: true })
    fs.writeFileSync(bin, '#!/bin/sh\ncase "$1" in\n  --list-cleaners) printf "apt.clean\\n" ;;\n  --preview) printf "Preview: 1MB\\n" ;;\nesac\n')
    fs.chmodSync(bin, 0o755)

    const result = await runCli(['storage', 'gc', '--dry-run'])

    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('includes BleachBit estimates')
    expect(result.stdout).toContain('bleachbit missingCleaners:')
    expect(result.stdout).toContain('apt.clean')
  })

  it('bare gc exits 2 without building a plan', async () => {
    const bin = process.env.MURAL_BLEACHBIT_BIN!
    const marker = path.join(root, 'bleachbit-invoked')
    fs.mkdirSync(path.dirname(bin), { recursive: true })
    fs.writeFileSync(bin, `#!/bin/sh\nprintf invoked > '${marker}'\n`)
    fs.chmodSync(bin, 0o755)

    const result = await runCli(['storage', 'gc'])

    expect(result.exitCode).toBe(2)
    expect(result.stderr).toContain('--dry-run or --yes')
    expect(fs.existsSync(marker)).toBe(false)
  })

  it('apply removes candidates with --yes', async () => {
    const orphan = path.join(process.env.FRAME_DATA_DIR!, 'uploads', 'orphan.png')
    const result = await runCli(['storage', 'gc', '--yes', '--json'])
    expect(result.exitCode).toBe(0)
    expect(fs.existsSync(orphan)).toBe(false)
    expect(JSON.parse(result.stdout).removed.length).toBeGreaterThan(0)
  })

  it('maps update lock contention to exit 1', async () => {
    const lock = await acquireUpdateLock(lockFile())
    expect(lock).not.toBeNull()
    try {
      const result = await runCli(['storage', 'gc', '--yes', '--json'])
      expect(result.exitCode).toBe(1)
      expect(result.stderr).toContain('update lock')
    } finally {
      lock!.release()
    }
  }, 35_000)

  it('shows storage commands and mural examples in mural help', async () => {
    const result = await runCli(['--help'])
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('mural - Digital frame management CLI')
    expect(result.stdout).toContain('Usage: mural <command>')
    expect(result.stdout).toContain('storage report [--json]')
    expect(result.stdout).toContain('storage gc --dry-run [--json]')
    expect(result.stdout).toContain('storage gc --yes [--json]')
    expect(result.stdout).toContain('mural install')
  })

  it('loads the installed frame environment for mural storage', async () => {
    const originalRead = fs.readFileSync.bind(fs)
    const spy = vi.spyOn(fs, 'readFileSync').mockImplementation(((file: any, ...args: any[]) =>
      file === '/etc/dscos/frame.env' ? 'FRAME_DATA_DIR=/var/lib/dscos/data\n' : originalRead(file, ...args)) as typeof fs.readFileSync)
    delete process.env.FRAME_DATA_DIR
    try {
      const result = await runCli(['storage', 'report', '--json'])
      expect(result.exitCode).toBe(0)
      const report = JSON.parse(result.stdout)
      expect(report.roots.find((entry: any) => entry.root === 'data').path).toBe('/var/lib/dscos/data')
    } finally {
      spy.mockRestore()
    }
  })

  it('does not expose storage on the legacy kiosk entry point', async () => {
    delete process.env.MURAL_CLI_ENTRY
    const result = await runCli(['storage', 'report'])
    expect(result.exitCode).toBe(2)
    expect(result.stderr).toContain('unknown command: storage (use mural storage)')

    const help = await runCli(['--help'])
    expect(help.exitCode).toBe(0)
    expect(help.stdout).toContain('kiosk - Digital frame management CLI')
    expect(help.stdout).toContain('Usage: kiosk <command>')
    expect(help.stdout).toContain('kiosk install')
    expect(help.stdout).not.toContain('storage report')
  })
})
