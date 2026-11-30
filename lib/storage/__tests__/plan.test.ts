import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { seedStorageFixture } from '../../../tests/fixtures/storage'
import { buildGcPlan } from '../plan'
import { DAY_MS } from '../fs-utils'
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

describe('storage planner', () => {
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

  it('classifies tier 1, tier 2, never-delete, and BleachBit candidates', async () => {
    const fixture = await seedStorageFixture(fs.mkdtempSync(path.join(os.tmpdir(), 'mural-plan-')))
    const exec: ExecFileFn = vi.fn(async (_file, args) => {
      if (args[0] === '--list-cleaners') return { stdout: 'apt.clean\napt.autoremove\nsystem.tmp\n', stderr: '' }
      if (args[0] === '--preview') return { stdout: 'Preview: 1MB\n', stderr: '' }
      return { stdout: '', stderr: '' }
    })
    const plan = await buildGcPlan({ nowMs: fixture.nowMs, exec })
    const paths = plan.candidates.map((candidate) => candidate.path)

    expect(paths).toContain(path.join(fixture.updateRoot, 'staging', '0.9.0'))
    expect(paths).toContain(path.join(fixture.updateRoot, 'backup', '0.9.0'))
    expect(paths).toContain(path.join(fixture.dataDir, 'backups', 'frame-a.db'))
    expect(paths).toContain('sqlite://display_history/expired')
    expect(paths).toContain(path.join(fixture.uploadsDir, 'orphan.png'))
    expect(paths).toContain(path.join(fixture.canvasAssetsDir, `${'d'.repeat(64)}.png`))
    expect(paths).toContain('apt.clean')

    expect(paths).not.toContain(fixture.appDir)
    expect(paths).not.toContain(path.join(fixture.updateRoot, 'backup', '1.0.0'))
    expect(paths).not.toContain(path.join(fixture.updateRoot, 'runtime-backup', 'broken'))
    expect(paths).not.toContain(path.join(fixture.dataDir, 'backups', 'frame-c.db'))
    expect(paths).not.toContain(path.join(fixture.uploadsDir, 'referenced.png'))

    expect(plan.candidates.every((candidate) => candidate.tier === 1 || candidate.tier === 2)).toBe(true)
    expect(plan.candidates.find((candidate) => candidate.path === 'apt.clean')!.provider).toBe('bleachbit')
    expect(plan.projectedBytes).toBe(plan.candidates.reduce((sum, candidate) => sum + candidate.bytes, 0))
  })

  it('does not change frame database bytes or mtimes while planning', async () => {
    const fixture = await seedStorageFixture(fs.mkdtempSync(path.join(os.tmpdir(), 'mural-plan-readonly-')))
    const dbFiles = (dir: string): string[] => {
      const found: string[] = []
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) found.push(...dbFiles(full))
        else if (entry.name.startsWith('frame.db')) found.push(full)
      }
      return found
    }
    const snapshot = () => Object.fromEntries(dbFiles(fixture.dataDir).map((file) => [file, {
      bytes: fs.readFileSync(file),
      mtimeMs: fs.statSync(file).mtimeMs,
    }]))
    const before = snapshot()
    expect(Object.keys(before).length).toBeGreaterThan(0)
    const exec: ExecFileFn = vi.fn(async () => ({ stdout: '', stderr: '' }))

    await buildGcPlan({ nowMs: fixture.nowMs, exec })

    const after = snapshot()
    expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort())
    for (const [file, initial] of Object.entries(before)) {
      expect(after[file].bytes.equals(initial.bytes)).toBe(true)
      expect(after[file].mtimeMs).toBe(initial.mtimeMs)
    }
  })

  it('uses the injected clock for app backup, database backup, and trash ages', async () => {
    const nowMs = Date.now() + 100 * DAY_MS
    const fixture = await seedStorageFixture(fs.mkdtempSync(path.join(os.tmpdir(), 'mural-plan-clock-')), nowMs)
    const trashDir = path.join(fixture.storageRoot, 'trash', 'old-batch')
    fs.mkdirSync(trashDir, { recursive: true })
    const stamp = new Date(nowMs - 20 * DAY_MS)
    fs.utimesSync(trashDir, stamp, stamp)
    const exec: ExecFileFn = vi.fn(async () => ({ stdout: '', stderr: '' }))
    const plan = await buildGcPlan({ nowMs, exec })
    const ageOf = (target: string) => plan.candidates.find((candidate) => candidate.path === target)!.ageDays

    expect(ageOf(path.join(fixture.updateRoot, 'backup', '0.9.0'))).toBeCloseTo(15, 0)
    expect(ageOf(path.join(fixture.dataDir, 'backups', 'frame-a.db'))).toBeCloseTo(6, 0)
    expect(ageOf(trashDir)).toBeCloseTo(20, 0)
  })
})
