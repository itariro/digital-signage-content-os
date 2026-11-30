# Mural Storage GC and Runtime Shrinking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a testable `mural storage` CLI that reports disk use, plans safe cleanup, reclaims space, and extends cleanup to allowlisted OS caches while the installed runtime gets smaller.

**Architecture:** A thin CLI boundary in `lib/kiosk/cli.ts` delegates to a new `lib/storage/` service with separate policy, report, plan, apply, OS cleanup, and database-reference modules. Cleanup uses the existing update lock and a two-phase same-filesystem trash so interruption leaves recoverable state rather than half-deleted trees. Packaging and installer changes share the runtime manifest so the app that ships is the app the report measures.

**Tech Stack:** TypeScript, Node `fs`/`statfs`, Vitest, better-sqlite3 update lock, BleachBit CLI, pnpm, Next.js build and release tooling.

---

## File structure

Create:

- `lib/storage/types.ts` - shared report, candidate, plan, and result types.
- `lib/storage/policy.ts` - roots, retention windows, free-space target, never-delete paths, BleachBit allowlist.
- `lib/storage/fs-utils.ts` - byte counting, mtime helpers, directory listing, path containment.
- `lib/storage/runtime-manifest.ts` - development-only file rules shared by report and packaging.
- `lib/storage/db-refs.ts` - SQLite reference reads and DB-row cleanup for history and canvas state.
- `lib/storage/os-cleanup.ts` - allowlisted BleachBit adapter.
- `lib/storage/report.ts` - read-only `StorageReport` builder.
- `lib/storage/plan.ts` - deterministic tier 1 and tier 2 candidate planner.
- `lib/storage/apply.ts` - locked, revalidating, two-phase cleanup applier.
- `lib/storage/index.ts` - public barrel.
- `lib/storage/__tests__/policy.test.ts` - policy tests.
- `lib/storage/__tests__/report.test.ts` - report tests.
- `lib/storage/__tests__/os-cleanup.test.ts` - BleachBit adapter tests.
- `lib/storage/__tests__/plan.test.ts` - planner tests.
- `lib/storage/__tests__/apply.test.ts` - applier tests.
- `lib/kiosk/__tests__/storage-cli.test.ts` - CLI integration tests.
- `tests/fixtures/storage.ts` - seeded storage fixture used by tests and evidence.
- `scripts/storage-before-evidence.mjs` - baseline capture script.
- `scripts/storage-evidence.ts` - after-change capture script.

Modify:

- `lib/kiosk/cli.ts` - `mural` mode, storage dispatch, update free-space guard, staging cleanup, production-only dependency install.
- `lib/kiosk/updater.ts` - no behavior change; its `acquireUpdateLock` and `lockFile` are reused.
- `lib/db/sqlite.ts` - resolve the database path on each open so tests can point the storage modules at a fixture database.
- `lib/release/archive.ts` - prune development-only files and reject them in verification.
- `install-kiosk.sh` - install `/usr/local/bin/mural` and add `bleachbit` to the apt package list.
- `docs/kiosk-cli.md` - operator docs for storage commands, retention, BleachBit, and exit codes.
- `docs/operations.md` - storage policy and real-device verification notes.
- `lib/kiosk/__tests__/update-command.test.ts` - free-space preflight and staging cleanup assertions.

The plan keeps one document because the approved spec defines a rollout order. Each task ends with running software and a commit.

---

### Task 1: Capture before evidence

**Files:**
- Create: `scripts/storage-before-evidence.mjs`

- [ ] **Step 1: Write the baseline capture script**

Create `scripts/storage-before-evidence.mjs`:

```js
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

function duKiB(target) {
  if (!fs.existsSync(target)) return 0
  const out = execFileSync('du', ['-sk', target], { encoding: 'utf8' })
  return Number(out.split(/\s+/)[0] || 0)
}

const version = JSON.parse(fs.readFileSync('package.json', 'utf8')).version
const evidenceDir = 'docs/evidence/storage'
const outDir = path.join(evidenceDir, 'release-before')
fs.mkdirSync(evidenceDir, { recursive: true })
execFileSync('pnpm', ['release:package', version, '--out', outDir], { stdio: 'inherit' })
const archive = fs.readdirSync(outDir).find((name) => name.endsWith('.tar.gz'))
const archivePath = archive ? path.join(outDir, archive) : ''
const entries = execFileSync('tar', ['-tzf', archivePath], { encoding: 'utf8' })
  .split('\n')
  .map((line) => line.replace(/^\.\//, '').replace(/\/$/, ''))
  .filter(Boolean)

const evidence = {
  capturedAt: new Date().toISOString(),
  version,
  workingTreeNextBytes: duKiB('.next') * 1024,
  nodeModulesBytes: duKiB('node_modules') * 1024,
  releaseArchiveBytes: archivePath ? fs.statSync(archivePath).size : 0,
  releaseArchiveEntries: entries.length,
  releaseArchivePath: archivePath,
  developmentOnlyEntries: entries.filter((entry) =>
    entry.startsWith('docs/') || entry.startsWith('tests/') || entry.includes('/__tests__/') || entry.endsWith('.map'),
  ),
}

fs.rmSync(outDir, { recursive: true, force: true })
fs.writeFileSync(path.join(evidenceDir, 'before.json'), JSON.stringify(evidence, null, 2) + '\n')
process.stdout.write(JSON.stringify(evidence, null, 2) + '\n')
```

`pnpm release:package` packages `git archive HEAD`, so it captures committed state. Run this task before any storage code changes and keep the generated archive for the before/after pair.

- [ ] **Step 2: Run the baseline capture**

Run:

```bash
pnpm build
node scripts/storage-before-evidence.mjs
```

Expected: `docs/evidence/storage/before.json` exists and contains non-zero `workingTreeNextBytes`, `nodeModulesBytes`, and `releaseArchiveBytes`.

- [ ] **Step 3: Commit the script and baseline**

```bash
git add scripts/storage-before-evidence.mjs docs/evidence/storage/before.json
git commit -m "test: capture storage baseline evidence"
```

---

### Task 2: Add storage types, filesystem helpers, and policy

**Files:**
- Create: `lib/storage/types.ts`
- Create: `lib/storage/fs-utils.ts`
- Create: `lib/storage/policy.ts`
- Create: `lib/storage/__tests__/policy.test.ts`
- Create: `lib/storage/runtime-manifest.ts`

- [ ] **Step 1: Write the failing policy test**

Create `lib/storage/__tests__/policy.test.ts`:

```ts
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test lib/storage/__tests__/policy.test.ts`

Expected: FAIL because `../policy` and `../runtime-manifest` do not exist.

- [ ] **Step 3: Create the shared types**

Create `lib/storage/types.ts`:

```ts
export type GcTier = 1 | 2
export type GcProvider = 'native' | 'bleachbit'
export type StorageRootName = 'app' | 'updates' | 'data' | 'trash' | 'bleachbit'

export interface RootUsage {
  root: StorageRootName
  path: string
  bytes: number
  files: number
}

export interface BleachBitStatus {
  available: boolean
  cleaners: string[]
}

export interface RuntimeUsage {
  path: string
  bytes: number
  files: number
  excludedBytes: number
}

export interface StorageReport {
  generatedAt: string
  freeBytes: number
  totalBytes: number
  targetBytes: number
  roots: RootUsage[]
  runtime: RuntimeUsage
  bleachbit: BleachBitStatus
  trash: string[]
}

export interface GcCandidate {
  path: string
  root: StorageRootName
  bytes: number
  tier: GcTier
  reason: string
  ageDays: number
  provider: GcProvider
  cleanerId?: string
  mtimeMs?: number
}

export interface GcPlan {
  generatedAt: string
  candidates: GcCandidate[]
  projectedBytes: number
  targetBytes: number
  freeBytes: number
}

export interface GcFailure {
  path: string
  reason: string
}

export interface GcResult {
  removedBytes: number
  removed: GcCandidate[]
  skipped: GcFailure[]
  failures: GcFailure[]
  bleachbitCleaners: string[]
  freeBytesBefore: number
  freeBytesAfter: number
  exitCode: 0 | 3
}
```

- [ ] **Step 4: Create filesystem helpers**

Create `lib/storage/fs-utils.ts`:

```ts
import fs from 'node:fs'
import path from 'node:path'

export const DAY_MS = 24 * 60 * 60 * 1000

export interface PathStats {
  bytes: number
  files: number
  mtimeMs: number
}

export function pathStats(target: string): PathStats {
  let st
  try {
    st = fs.lstatSync(target)
  } catch {
    return { bytes: 0, files: 0, mtimeMs: 0 }
  }
  if (st.isSymbolicLink() || !st.isFile()) return { bytes: 0, files: 0, mtimeMs: st.mtimeMs }
  return { bytes: st.size, files: 1, mtimeMs: st.mtimeMs }
}

export function dirStats(target: string): PathStats {
  const result: PathStats = { bytes: 0, files: 0, mtimeMs: 0 }
  const walk = (current: string) => {
    let st
    try {
      st = fs.lstatSync(current)
    } catch {
      return
    }
    if (st.isSymbolicLink()) return
    if (st.isDirectory()) {
      result.mtimeMs = Math.max(result.mtimeMs, st.mtimeMs)
      for (const name of fs.readdirSync(current)) walk(path.join(current, name))
      return
    }
    if (st.isFile()) {
      result.bytes += st.size
      result.files += 1
      result.mtimeMs = Math.max(result.mtimeMs, st.mtimeMs)
    }
  }
  walk(target)
  return result
}

export function ageDays(mtimeMs: number, nowMs = Date.now()): number {
  if (!mtimeMs) return 0
  return Math.max(0, (nowMs - mtimeMs) / DAY_MS)
}

export function filesystemStats(target: string): { totalBytes: number; freeBytes: number } {
  if (process.env.MURAL_TEST_TOTAL_BYTES && process.env.MURAL_TEST_FREE_BYTES) {
    return {
      totalBytes: Number(process.env.MURAL_TEST_TOTAL_BYTES),
      freeBytes: Number(process.env.MURAL_TEST_FREE_BYTES),
    }
  }
  let dir = path.resolve(target)
  while (!fs.existsSync(dir)) {
    const parent = path.dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  const stats = fs.statfsSync(fs.existsSync(dir) ? dir : path.parse(dir).root)
  return {
    totalBytes: stats.blocks * stats.bsize,
    freeBytes: stats.bavail * stats.bsize,
  }
}

export function listDirs(target: string): string[] {
  if (!fs.existsSync(target)) return []
  return fs
    .readdirSync(target, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(target, entry.name))
    .sort((a, b) => a.localeCompare(b))
}

export function listFiles(target: string): string[] {
  if (!fs.existsSync(target)) return []
  const found: string[] = []
  const walk = (current: string) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.isFile()) found.push(full)
    }
  }
  walk(target)
  return found.sort((a, b) => a.localeCompare(b))
}
```

- [ ] **Step 5: Create the runtime manifest**

Create `lib/storage/runtime-manifest.ts`:

```ts
import fs from 'node:fs'
import path from 'node:path'

export function isDevelopmentOnly(relative: string): boolean {
  const normalized = relative.replace(/\\/g, '/').replace(/^\.\//, '')
  if (normalized === '.git' || normalized.startsWith('.git/')) return true
  if (normalized === '.next/cache' || normalized.startsWith('.next/cache/')) return true
  if (normalized === 'node_modules' || normalized.startsWith('node_modules/')) return true
  if (normalized === 'docs' || normalized.startsWith('docs/')) return true
  if (normalized === 'tests' || normalized.startsWith('tests/')) return true
  if (normalized === 'examples' || normalized.startsWith('examples/')) return true
  if (normalized.startsWith('.vscode/') || normalized.startsWith('.idea/')) return true
  if (normalized.endsWith('.map')) return true
  if (normalized === '__tests__' || normalized.startsWith('__tests__/') || normalized.includes('/__tests__/')) return true
  if (/\.(test|spec)\.[cm]?[jt]sx?$/.test(normalized)) return true
  return false
}

export function pruneRuntimeExcludes(root: string): string[] {
  const removed: string[] = []
  const walk = (dir: string) => {
    if (!fs.existsSync(dir)) return
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      const relative = path.relative(root, full).replace(/\\/g, '/')
      if (isDevelopmentOnly(relative)) {
        fs.rmSync(full, { recursive: true, force: true })
        removed.push(relative)
        continue
      }
      if (entry.isDirectory()) walk(full)
    }
  }
  walk(root)
  return removed.sort((a, b) => a.localeCompare(b))
}
```

- [ ] **Step 6: Resolve the SQLite database path at call time**

`lib/db/sqlite.ts` currently captures `FRAME_DB_PATH` at module load. Storage tests set that variable inside a fixture, so the captured path would point at the default `.data/frame.db`. Change the module to resolve paths inside `getSqliteDb` and reopen when the path changes:

```ts
function resolvedPaths() {
  const DATA_DIR = process.env.FRAME_DATA_DIR || `${process.cwd()}/.data`
  return { DATA_DIR, DB_PATH: process.env.FRAME_DB_PATH || path.join(DATA_DIR, 'frame.db') }
}

let cachedPath: string | null = null

export function getSqliteDb() {
  const { DB_PATH } = resolvedPaths()
  if (_db && cachedPath === DB_PATH) return _db
  if (_db) {
    try { _raw?.close() } catch {}
    _db = null
    _raw = null
  }
  const sqlite = new Database(DB_PATH)
  sqlite.pragma('journal_mode = WAL')
  sqlite.pragma('foreign_keys = ON')
  _raw = sqlite
  _db = drizzle(sqlite, { schema })
  cachedPath = DB_PATH
  return _db
}

export function getSqliteRaw() {
  if (!_db || cachedPath !== resolvedPaths().DB_PATH) getSqliteDb()
  return _raw!
}

export function getSqlitePath() { return resolvedPaths().DB_PATH }

export function resetSqliteDb() {
  _db = null
  _raw = null
  cachedPath = null
}
```

This keeps production behavior unchanged and removes test-order dependence.

- [ ] **Step 7: Create the policy module**

Create `lib/storage/policy.ts`:

```ts
import path from 'node:path'

export const GIB = 1024 ** 3
export const DEFAULT_FREE_TARGET_BYTES = 2 * GIB

export const RETENTION = {
  runtimeSnapshotDays: 7,
  dbBackups: 3,
  historyDays: 7,
  orphanDays: 30,
  appBackups: 1,
} as const

export const BLEACHBIT_ALLOWLIST = [
  'apt.clean',
  'apt.autoclean',
  'system.tmp',
  'system.rotated_logs',
  'system.trash',
  'thumbnails.cache',
] as const

export function dataDir(): string {
  return process.env.FRAME_DATA_DIR || path.join(process.cwd(), '.data')
}

export function appDir(): string {
  return process.env.DSCOS_APP_DIR || '/opt/dscos'
}

export function updateRoot(): string {
  return process.env.KIOSK_UPDATE_ROOT || '/var/lib/dscos-updates'
}

export function storageRoot(): string {
  return process.env.MURAL_STORAGE_ROOT || path.join(updateRoot(), 'storage')
}

export function trashRoot(): string {
  return path.join(storageRoot(), 'trash')
}

export function stagingRoot(): string {
  return path.join(updateRoot(), 'staging')
}

export function backupRoot(): string {
  return path.join(updateRoot(), 'backup')
}

export function runtimeBackupRoot(): string {
  return path.join(updateRoot(), 'runtime-backup')
}

export function stateFile(): string {
  return process.env.KIOSK_UPDATE_STATE || path.join(updateRoot(), 'state.json')
}

export function lockFile(): string {
  return path.join(updateRoot(), 'lock.db')
}

export function dbPath(): string {
  return process.env.FRAME_DB_PATH || path.join(dataDir(), 'frame.db')
}

export function dbBackupsDir(): string {
  return path.join(dataDir(), 'backups')
}

export function assetsDir(): string {
  return path.join(dataDir(), 'assets')
}

export function canvasAssetsDir(): string {
  return path.join(dataDir(), 'canvas-assets')
}

export function uploadsDir(): string {
  return path.join(dataDir(), 'uploads')
}

export function mediaDir(): string {
  return path.join(dataDir(), 'media')
}

export function targetFreeBytes(totalBytes: number): number {
  return Math.min(DEFAULT_FREE_TARGET_BYTES, Math.floor(totalBytes * 0.2))
}

export function neverDeletePaths(): string[] {
  return [
    appDir(),
    stateFile(),
    lockFile(),
    '/etc/kiosk/kiosk.conf',
    '/etc/dscos/frame.env',
    dbPath(),
  ]
}

export function isNeverDeletePath(target: string): boolean {
  const resolved = path.resolve(target)
  return neverDeletePaths().some((keep) => {
    const root = path.resolve(keep)
    return resolved === root || resolved.startsWith(root + path.sep)
  })
}
```

- [ ] **Step 8: Run the test to verify it passes**

Run: `pnpm test lib/storage/__tests__/policy.test.ts`

Expected: PASS, 5 tests.

- [ ] **Step 9: Commit**

```bash
git add lib/storage/types.ts lib/storage/fs-utils.ts lib/storage/policy.ts lib/storage/runtime-manifest.ts lib/db/sqlite.ts lib/storage/__tests__/policy.test.ts
git commit -m "feat: add storage policy and filesystem primitives"
```

---

### Task 3: Add the seeded storage fixture

**Files:**
- Create: `tests/fixtures/storage.ts`

- [ ] **Step 1: Write a failing fixture smoke test**

Create `lib/storage/__tests__/fixture.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { seedStorageFixture } from '../../../tests/fixtures/storage'

describe('storage fixture', () => {
  it('seeds representative app, update, backup, and data roots', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mural-fixture-'))
    const fixture = await seedStorageFixture(root)
    expect(fs.existsSync(path.join(fixture.appDir, 'package.json'))).toBe(true)
    expect(fs.existsSync(path.join(fixture.updateRoot, 'staging', '1.0.0'))).toBe(true)
    expect(fs.existsSync(path.join(fixture.dataDir, 'frame.db'))).toBe(true)
    expect(fs.existsSync(path.join(fixture.uploadsDir, 'referenced.png'))).toBe(true)
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test lib/storage/__tests__/fixture.test.ts`

Expected: FAIL because `tests/fixtures/storage.ts` does not exist.

- [ ] **Step 3: Create the fixture**

Create `tests/fixtures/storage.ts`:

```ts
import fs from 'node:fs'
import path from 'node:path'

export interface StorageFixture {
  root: string
  dataDir: string
  updateRoot: string
  storageRoot: string
  appDir: string
  assetsDir: string
  canvasAssetsDir: string
  uploadsDir: string
  mediaDir: string
  nowMs: number
}

function write(pathname: string, contents: string) {
  fs.mkdirSync(path.dirname(pathname), { recursive: true })
  fs.writeFileSync(pathname, contents)
}

function setOld(pathname: string, days: number, nowMs: number) {
  if (!fs.existsSync(pathname)) return
  const stamp = new Date(nowMs - days * 24 * 60 * 60 * 1000)
  const walk = (target: string) => {
    const st = fs.lstatSync(target)
    fs.utimesSync(target, stamp, stamp)
    if (st.isDirectory()) {
      for (const name of fs.readdirSync(target)) walk(path.join(target, name))
    }
  }
  walk(pathname)
}

export async function seedStorageFixture(root: string, nowMs = Date.now()): Promise<StorageFixture> {
  fs.rmSync(root, { recursive: true, force: true })
  const dataDir = path.join(root, 'data')
  const updateRoot = path.join(root, 'updates')
  const storageRoot = path.join(root, 'storage')
  const appDir = path.join(root, 'app')
  const assetsDir = path.join(dataDir, 'assets')
  const canvasAssetsDir = path.join(dataDir, 'canvas-assets')
  const uploadsDir = path.join(dataDir, 'uploads')
  const mediaDir = path.join(dataDir, 'media')

  fs.mkdirSync(dataDir, { recursive: true })
  fs.mkdirSync(updateRoot, { recursive: true })
  fs.mkdirSync(storageRoot, { recursive: true })
  fs.mkdirSync(appDir, { recursive: true })

  const env = process.env as Record<string, string | undefined>
  env.FRAME_MODE = 'instance'
  delete env.DATABASE_URL
  env.FRAME_DATA_DIR = dataDir
  env.FRAME_DB_PATH = path.join(dataDir, 'frame.db')
  env.KIOSK_UPDATE_ROOT = updateRoot
  env.KIOSK_UPDATE_STATE = path.join(updateRoot, 'state.json')
  env.DSCOS_APP_DIR = appDir
  env.MURAL_STORAGE_ROOT = storageRoot
  env.MURAL_BLEACHBIT_BIN = path.join(root, 'bin', 'bleachbit')
  delete env.MURAL_TEST_TOTAL_BYTES
  delete env.MURAL_TEST_FREE_BYTES

  const { resetSqliteDb } = await import('../../lib/db/sqlite')
  resetSqliteDb()
  const { initInstance } = await import('../../lib/lifecycle')
  await initInstance()

  write(path.join(appDir, 'package.json'), JSON.stringify({ version: '1.0.0' }))
  write(path.join(appDir, 'lib', 'kiosk', 'cli.ts'), '// current cli\n')

  write(path.join(updateRoot, 'staging', '1.0.0', 'package.json'), JSON.stringify({ version: '1.0.0' }))
  write(path.join(updateRoot, 'staging', '0.9.0', 'package.json'), JSON.stringify({ version: '0.9.0' }))
  write(path.join(updateRoot, 'staging', 'old.tar.gz'), 'archive bytes'.repeat(100))
  setOld(path.join(updateRoot, 'staging', '0.9.0'), 20, nowMs)
  setOld(path.join(updateRoot, 'staging', 'old.tar.gz'), 20, nowMs)

  write(path.join(updateRoot, 'backup', '1.0.0', 'package.json'), JSON.stringify({ version: '1.0.0' }))
  write(path.join(updateRoot, 'backup', '0.9.0', 'package.json'), JSON.stringify({ version: '0.9.0' }))
  write(path.join(updateRoot, 'backup', '0.8.0', 'package.json'), JSON.stringify({ version: '0.8.0' }))
  write(
    path.join(updateRoot, 'state.json'),
    JSON.stringify({ lastBackup: path.join(updateRoot, 'backup', '1.0.0'), installedVersion: '1.0.0' }),
  )
  setOld(path.join(updateRoot, 'backup', '0.9.0'), 15, nowMs)
  setOld(path.join(updateRoot, 'backup', '0.8.0'), 30, nowMs)

  write(path.join(updateRoot, 'runtime-backup', 'newest', 'manifest.json'), '{}')
  write(path.join(updateRoot, 'runtime-backup', 'old', 'manifest.json'), '{}')
  write(path.join(updateRoot, 'runtime-backup', 'broken', 'manifest.json'), '{}')
  write(path.join(updateRoot, 'runtime-backup', 'broken', 'incomplete'), '')
  setOld(path.join(updateRoot, 'runtime-backup', 'newest'), 1, nowMs)
  setOld(path.join(updateRoot, 'runtime-backup', 'old'), 20, nowMs)
  setOld(path.join(updateRoot, 'runtime-backup', 'broken'), 40, nowMs)

  // initInstance may have written its own migration snapshot. Replace it with
  // a controlled set so retention assertions are deterministic.
  fs.rmSync(path.join(dataDir, 'backups'), { recursive: true, force: true })
  for (const name of ['frame-a.db', 'frame-b.db', 'frame-c.db', 'frame-d.db']) {
    write(path.join(dataDir, 'backups', name), name.repeat(200))
  }
  write(path.join(dataDir, 'backups', 'frame-a.db-wal'), 'wal')
  write(path.join(dataDir, 'backups', 'frame-a.db-shm'), 'shm')
  const backups = ['frame-a.db', 'frame-b.db', 'frame-c.db', 'frame-d.db']
  backups.forEach((name, index) => setOld(path.join(dataDir, 'backups', name), (3 - index) * 2, nowMs))
  setOld(path.join(dataDir, 'backups', 'frame-a.db-wal'), 6, nowMs)
  setOld(path.join(dataDir, 'backups', 'frame-a.db-shm'), 6, nowMs)

  write(path.join(assetsDir, 'aaaaaaaaaaaa.png'), 'registered asset')
  write(path.join(assetsDir, 'bbbbbbbbbbbb.png'), 'orphan asset')
  setOld(path.join(assetsDir, 'bbbbbbbbbbbb.png'), 40, nowMs)

  write(path.join(canvasAssetsDir, `${'c'.repeat(64)}.png`), 'referenced canvas')
  write(path.join(canvasAssetsDir, `${'d'.repeat(64)}.png`), 'orphan canvas')
  setOld(path.join(canvasAssetsDir, `${'d'.repeat(64)}.png`), 40, nowMs)

  write(path.join(uploadsDir, 'referenced.png'), 'referenced upload')
  write(path.join(uploadsDir, 'orphan.png'), 'orphan upload')
  setOld(path.join(uploadsDir, 'orphan.png'), 40, nowMs)

  write(path.join(mediaDir, 'referenced.png'), 'referenced media')
  write(path.join(mediaDir, 'orphan.png'), 'orphan media')
  setOld(path.join(mediaDir, 'orphan.png'), 40, nowMs)

  const { getSqliteRaw } = await import('../../lib/db/sqlite')
  const raw = getSqliteRaw() as any
  const created = nowMs - 60_000
  raw.prepare(
    `INSERT INTO frame_documents
      (id, identifier, name, data, created_at, updated_at, revision, resolution_width, resolution_height)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    'frame-1',
    'home',
    'Home',
    JSON.stringify({
      image: '/api/uploads/referenced.png',
      media: '/api/media/referenced.png',
      assetId: 'asset-1',
      canvas: `canvas-asset:${'c'.repeat(64)}`,
    }),
    created,
    created,
    1,
    1080,
    1920,
  )
  raw.prepare(
    `INSERT INTO assets
      (id, type, name, mime, size, hash, version, created_at, updated_at, ref_count, source)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run('asset-1', 'image', 'aaaaaaaaaaaa.png', 'image/png', 16, 'a'.repeat(64), 1, created, created, 1, 'local')
  raw.prepare(
    'INSERT INTO canvas_assets (hash, mime, size, created_at) VALUES (?, ?, ?, ?)',
  ).run('c'.repeat(64), 'image/png', 16, created)
  raw.prepare(
    `INSERT INTO display_history
      (frame_id, decision_id, rule_id, layout_id, shown_at, score)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run('frame-1', 'old-decision', null, 'layout-1', nowMs - 20 * 86_400_000, 1)
  raw.prepare(
    `INSERT INTO display_history
      (frame_id, decision_id, rule_id, layout_id, shown_at, score)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run('frame-1', 'recent-decision', null, 'layout-2', nowMs - 60_000, 1)
  raw.prepare(
    'INSERT INTO canvas_state (instance_id, revision, data, updated_at) VALUES (?, ?, ?, ?)',
  ).run(
    'instance-dead',
    1,
    JSON.stringify({ active: { releaseAt: nowMs - 86_400_000 }, pending: null, identify: null }),
    nowMs - 10 * 86_400_000,
  )
  raw.prepare(
    'INSERT INTO canvas_state (instance_id, revision, data, updated_at) VALUES (?, ?, ?, ?)',
  ).run(
    'instance-live',
    1,
    JSON.stringify({ active: { releaseAt: null }, pending: { revision: 9 }, identify: null }),
    nowMs - 60_000,
  )

  return {
    root,
    dataDir,
    updateRoot,
    storageRoot,
    appDir,
    assetsDir,
    canvasAssetsDir,
    uploadsDir,
    mediaDir,
    nowMs,
  }
}
```

- [ ] **Step 4: Run the fixture test**

Run: `pnpm test lib/storage/__tests__/fixture.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add tests/fixtures/storage.ts lib/storage/__tests__/fixture.test.ts
git commit -m "test: add seeded storage fixture"
```

---

### Task 4: Add the BleachBit adapter

**Files:**
- Create: `lib/storage/os-cleanup.ts`
- Create: `lib/storage/__tests__/os-cleanup.test.ts`

- [ ] **Step 1: Write failing adapter tests**

Create `lib/storage/__tests__/os-cleanup.test.ts`:

```ts
import { describe, it, expect, vi } from 'vitest'
import {
  assertAllowedIds,
  clean,
  listCleaners,
  parsePreviewBytes,
  preview,
  resolveAllowlist,
} from '../os-cleanup'
import type { ExecFileFn } from '../os-cleanup'

describe('os cleanup adapter', () => {
  it('lists and filters only allowlisted cleaner IDs', async () => {
    const exec: ExecFileFn = vi.fn(async () => ({
      stdout: 'apt.clean\napt.autoremove\nsystem.tmp\nsystem.memory\n',
      stderr: '',
    }))
    const available = await listCleaners(exec)
    expect(available).toContain('system.tmp')
    expect(resolveAllowlist(available)).toEqual([
      'apt.clean',
      'system.tmp',
      'thumbnails.cache',
    ].filter((id) => available.includes(id)))
  })

  it('parses human-sized preview output', () => {
    expect(parsePreviewBytes('Preview: apt cache 12.5MB\n')).toBe(13_107_200)
    expect(parsePreviewBytes('total 1.0GB\n')).toBe(1_073_741_824)
  })

  it('previews a single cleaner without writing', async () => {
    const exec: ExecFileFn = vi.fn(async (_file, args) => ({
      stdout: 'Preview: 2.0 MB\n',
      stderr: '',
    }))
    const result = await preview('apt.clean', exec)
    expect(result.bytes).toBe(2_097_152)
    expect(exec).toHaveBeenCalledWith('/test/bleachbit', ['--preview', 'apt.clean'])
  })

  it('refuses forbidden cleaner IDs before invoking BleachBit', async () => {
    const exec: ExecFileFn = vi.fn(async () => ({ stdout: '', stderr: '' }))
    expect(() => assertAllowedIds(['system.memory'])).toThrow(/not allowlisted/)
    await expect(clean(['system.memory'], exec)).rejects.toThrow(/not allowlisted/)
    expect(exec).not.toHaveBeenCalled()
  })

  it('cleans only allowlisted IDs', async () => {
    process.env.MURAL_BLEACHBIT_BIN = '/test/bleachbit'
    const exec: ExecFileFn = vi.fn(async () => ({ stdout: 'cleaned\n', stderr: '' }))
    const result = await clean(['apt.clean', 'system.tmp'], exec)
    expect(result.output).toContain('cleaned')
    expect(exec).toHaveBeenCalledWith('/test/bleachbit', ['--clean', 'apt.clean', 'system.tmp'])
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test lib/storage/__tests__/os-cleanup.test.ts`

Expected: FAIL because `../os-cleanup` does not exist.

- [ ] **Step 3: Implement the adapter**

Create `lib/storage/os-cleanup.ts`:

```ts
import { execFile } from 'node:child_process'
import { BLEACHBIT_ALLOWLIST } from './policy'

export interface ExecResult {
  stdout: string
  stderr: string
}

export type ExecFileFn = (file: string, args: string[]) => Promise<ExecResult>

const runExecFile: ExecFileFn = (file, args) =>
  new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      { encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) reject(new Error(String(stderr || stdout || error.message)))
        else resolve({ stdout: String(stdout), stderr: String(stderr) })
      },
    )
  })

export function bleachbitBin(): string {
  return process.env.MURAL_BLEACHBIT_BIN || '/usr/bin/bleachbit'
}

export function assertAllowedIds(ids: string[]): void {
  const allowed = new Set<string>(BLEACHBIT_ALLOWLIST)
  const rejected = ids.filter((id) => !allowed.has(id))
  if (rejected.length) throw new Error(`BleachBit cleaner not allowlisted: ${rejected.join(', ')}`)
}

export async function listCleaners(exec: ExecFileFn = runExecFile): Promise<string[]> {
  try {
    const { stdout } = await exec(bleachbitBin(), ['--list-cleaners'])
    return stdout
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => /^[a-z0-9_-]+\.[a-z0-9_-]+$/i.test(line))
  } catch {
    return []
  }
}

export function resolveAllowlist(available: string[]): string[] {
  const set = new Set(available)
  return BLEACHBIT_ALLOWLIST.filter((id) => set.has(id))
}

export function parsePreviewBytes(output: string): number {
  const units: Record<string, number> = {
    b: 1,
    kb: 1024,
    kib: 1024,
    mb: 1024 ** 2,
    mib: 1024 ** 2,
    gb: 1024 ** 3,
    gib: 1024 ** 3,
  }
  const re = /([\d.]+)\s*(KiB|MiB|GiB|KB|MB|GB|B)\b/gi
  let total = 0
  for (const match of output.matchAll(re)) {
    const amount = Number(match[1])
    const multiplier = units[match[2].toLowerCase()] ?? 1
    if (Number.isFinite(amount)) total += Math.round(amount * multiplier)
  }
  return total
}

export async function preview(id: string, exec: ExecFileFn = runExecFile): Promise<{ bytes: number; output: string }> {
  assertAllowedIds([id])
  const { stdout } = await exec(bleachbitBin(), ['--preview', id])
  return { bytes: parsePreviewBytes(stdout), output: stdout }
}

export async function clean(ids: string[], exec: ExecFileFn = runExecFile): Promise<{ output: string }> {
  assertAllowedIds(ids)
  if (!ids.length) return { output: '' }
  const { stdout, stderr } = await exec(bleachbitBin(), ['--clean', ...ids])
  return { output: `${stdout}\n${stderr}`.trim() }
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm test lib/storage/__tests__/os-cleanup.test.ts`

Expected: PASS, 5 tests.

- [ ] **Step 5: Commit**

```bash
git add lib/storage/os-cleanup.ts lib/storage/__tests__/os-cleanup.test.ts
git commit -m "feat: add allowlisted BleachBit adapter"
```

---

### Task 5: Add DB reference reads and DB-row cleanup

**Files:**
- Create: `lib/storage/db-refs.ts`

- [ ] **Step 1: Write failing DB reference tests**

Create `lib/storage/__tests__/db-refs.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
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

describe('storage db refs', () => {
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test lib/storage/__tests__/db-refs.test.ts`

Expected: FAIL because `../db-refs` does not exist.

- [ ] **Step 3: Implement DB references**

Create `lib/storage/db-refs.ts`:

```ts
import { getDatabaseMode } from '../db/mode'
import { getSqliteRaw } from '../db/sqlite'
import { parseCanvasAssetRef } from '../canvas/asset-refs'

export interface StorageDbRefs {
  uploadNames: Set<string>
  mediaNames: Set<string>
  assetNames: Set<string>
  assetIds: Set<string>
  canvasHashes: Set<string>
}

function walkStrings(value: unknown, visit: (text: string) => void): void {
  if (typeof value === 'string') {
    visit(value)
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) walkStrings(item, visit)
    return
  }
  if (value && typeof value === 'object') {
    for (const item of Object.values(value as Record<string, unknown>)) walkStrings(item, visit)
  }
}

function parseJson(text: unknown): unknown {
  try {
    return typeof text === 'string' ? JSON.parse(text) : text
  } catch {
    return null
  }
}

export function readStorageDbRefs(): StorageDbRefs | null {
  if (getDatabaseMode() !== 'sqlite') return null
  const raw = getSqliteRaw() as any
  const refs: StorageDbRefs = {
    uploadNames: new Set<string>(),
    mediaNames: new Set<string>(),
    assetNames: new Set<string>(),
    assetIds: new Set<string>(),
    canvasHashes: new Set<string>(),
  }

  for (const row of raw.prepare('SELECT data FROM frame_documents').all() as Array<{ data: unknown }>) {
    walkStrings(parseJson(row.data), (text) => {
      const upload = text.match(/^\/api\/uploads\/([^/?#]+)$/)
      if (upload) refs.uploadNames.add(upload[1])
      const media = text.match(/^\/api\/media\/([^/?#]+)$/)
      if (media) refs.mediaNames.add(media[1])
      const canvas = parseCanvasAssetRef(text)
      if (canvas) refs.canvasHashes.add(canvas)
    })
  }

  for (const row of raw.prepare('SELECT data FROM canvas_state').all() as Array<{ data: unknown }>) {
    walkStrings(parseJson(row.data), (text) => {
      const upload = text.match(/^\/api\/uploads\/([^/?#]+)$/)
      if (upload) refs.uploadNames.add(upload[1])
      const media = text.match(/^\/api\/media\/([^/?#]+)$/)
      if (media) refs.mediaNames.add(media[1])
      const canvas = parseCanvasAssetRef(text)
      if (canvas) refs.canvasHashes.add(canvas)
    })
  }

  for (const row of raw.prepare('SELECT id, name FROM assets').all() as Array<{ id: string; name: string }>) {
    refs.assetIds.add(row.id)
    refs.assetNames.add(row.name)
  }

  // canvas_assets is a local file registry, not a reference set. Only hashes
  // found in frame documents or canvas state protect a file from tier 2 GC.
  return refs
}

export function countOldHistory(cutoffMs: number): number {
  if (getDatabaseMode() !== 'sqlite') return 0
  const raw = getSqliteRaw() as any
  const row = raw.prepare('SELECT count(*) AS n FROM display_history WHERE shown_at < ?').get(cutoffMs)
  return Number(row?.n ?? 0)
}

export function deleteOldHistory(cutoffMs: number): number {
  if (getDatabaseMode() !== 'sqlite') return 0
  const raw = getSqliteRaw() as any
  return Number(raw.prepare('DELETE FROM display_history WHERE shown_at < ?').run(cutoffMs).changes ?? 0)
}

function isExpiredCanvasState(data: unknown, nowMs: number): boolean {
  const state = parseJson(data) as any
  if (!state || typeof state !== 'object') return false
  if (state.pending) return false
  if (state.identify && typeof state.identify.until === 'number' && state.identify.until > nowMs) return false
  if (!state.active) return true
  if (state.active.releaseAt === null || state.active.releaseAt === undefined) return false
  return Number(state.active.releaseAt) <= nowMs
}

export function countExpiredCanvasState(nowMs: number): number {
  if (getDatabaseMode() !== 'sqlite') return 0
  const raw = getSqliteRaw() as any
  const rows = raw.prepare('SELECT data FROM canvas_state').all() as Array<{ data: unknown }>
  return rows.filter((row) => isExpiredCanvasState(row.data, nowMs)).length
}

export function deleteExpiredCanvasState(nowMs: number): number {
  if (getDatabaseMode() !== 'sqlite') return 0
  const raw = getSqliteRaw() as any
  const rows = raw.prepare('SELECT instance_id, revision, data FROM canvas_state').all() as Array<{
    instance_id: string
    revision: number
    data: unknown
  }>
  let deleted = 0
  for (const row of rows) {
    if (!isExpiredCanvasState(row.data, nowMs)) continue
    const result = raw
      .prepare('DELETE FROM canvas_state WHERE instance_id = ? AND revision = ?')
      .run(row.instance_id, row.revision)
    deleted += Number(result.changes ?? 0)
  }
  return deleted
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm test lib/storage/__tests__/db-refs.test.ts`

Expected: PASS, 2 tests.

- [ ] **Step 5: Commit**

```bash
git add lib/storage/db-refs.ts lib/storage/__tests__/db-refs.test.ts
git commit -m "feat: read storage database references"
```

---

### Task 6: Build the read-only storage report

**Files:**
- Create: `lib/storage/report.ts`
- Create: `lib/storage/index.ts`
- Create: `lib/storage/__tests__/report.test.ts`

- [ ] **Step 1: Write failing report tests**

Create `lib/storage/__tests__/report.test.ts`:

```ts
import { describe, it, expect, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { seedStorageFixture } from '../../../tests/fixtures/storage'
import { buildStorageReport } from '../report'
import type { ExecFileFn } from '../os-cleanup'

describe('storage report', () => {
  it('reports free space, roots, runtime bytes, BleachBit, and trash without writing', async () => {
    const fixture = await seedStorageFixture(fs.mkdtempSync(path.join(os.tmpdir(), 'mural-report-')))
    fs.mkdirSync(path.join(fixture.storageRoot, 'trash', 'old-batch'), { recursive: true })
    fs.writeFileSync(path.join(fixture.storageRoot, 'trash', 'old-batch', 'plan.json'), '{}')
    const exec: ExecFileFn = vi.fn(async (_file, args) => {
      if (args[0] === '--list-cleaners') return { stdout: 'apt.clean\nsystem.tmp\n', stderr: '' }
      return { stdout: '', stderr: '' }
    })
    const before = fs.readdirSync(fixture.root)
    const report = await buildStorageReport({ exec })
    expect(report.freeBytes).toBeGreaterThanOrEqual(0)
    expect(report.totalBytes).toBeGreaterThan(0)
    expect(report.targetBytes).toBe(Math.min(2 * 1024 ** 3, Math.floor(report.totalBytes * 0.2)))
    expect(report.roots.map((root) => root.root)).toEqual(['app', 'updates', 'data', 'trash'])
    expect(report.roots.find((root) => root.root === 'updates')!.bytes).toBeGreaterThan(0)
    expect(report.runtime.path).toBe(fixture.appDir)
    expect(report.runtime.files).toBeGreaterThan(0)
    expect(report.bleachbit).toEqual({ available: true, cleaners: ['apt.clean', 'system.tmp'] })
    expect(report.trash).toHaveLength(1)
    expect(fs.readdirSync(fixture.root)).toEqual(before)
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test lib/storage/__tests__/report.test.ts`

Expected: FAIL because `../report` does not exist.

- [ ] **Step 3: Implement the report**

Create `lib/storage/report.ts`:

```ts
import fs from 'node:fs'
import path from 'node:path'
import {
  appDir,
  dataDir,
  storageRoot,
  targetFreeBytes,
  trashRoot,
  updateRoot,
} from './policy'
import { dirStats, filesystemStats, listDirs, pathStats } from './fs-utils'
import { listCleaners, type ExecFileFn } from './os-cleanup'
import { isDevelopmentOnly } from './runtime-manifest'
import type { RootUsage, StorageReport } from './types'

function runtimeUsage(root: string) {
  const result = { bytes: 0, files: 0, excludedBytes: 0 }
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      const relative = path.relative(root, full).replace(/\\/g, '/')
      if (isDevelopmentOnly(relative)) {
        result.excludedBytes += entry.isDirectory() ? dirStats(full).bytes : pathStats(full).bytes
        continue
      }
      if (entry.isDirectory()) walk(full)
      else if (entry.isFile()) {
        result.bytes += pathStats(full).bytes
        result.files += 1
      }
    }
  }
  if (fs.existsSync(root)) walk(root)
  return { path: root, ...result }
}

export async function buildStorageReport(opts: { exec?: ExecFileFn } = {}): Promise<StorageReport> {
  const roots: Array<{ root: RootUsage['root']; path: string }> = [
    { root: 'app', path: appDir() },
    { root: 'updates', path: updateRoot() },
    { root: 'data', path: dataDir() },
    { root: 'trash', path: trashRoot() },
  ]
  const usage = roots.map(({ root, path: rootPath }) => {
    const stats = dirStats(rootPath)
    return { root, path: rootPath, bytes: stats.bytes, files: stats.files }
  })
  const cleaners = await listCleaners(opts.exec)
  const fsStats = filesystemStats(storageRoot())
  return {
    generatedAt: new Date().toISOString(),
    freeBytes: fsStats.freeBytes,
    totalBytes: fsStats.totalBytes,
    targetBytes: targetFreeBytes(fsStats.totalBytes),
    roots: usage,
    runtime: runtimeUsage(appDir()),
    bleachbit: { available: cleaners.length > 0, cleaners },
    trash: listDirs(trashRoot()),
  }
}
```

Create `lib/storage/index.ts`:

```ts
export * from './types'
export { buildStorageReport } from './report'
export { buildGcPlan } from './plan'
export { applyGc } from './apply'
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm test lib/storage/__tests__/report.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/storage/report.ts lib/storage/index.ts lib/storage/__tests__/report.test.ts
git commit -m "feat: add storage report service"
```

---

### Task 7: Build the deterministic cleanup planner

**Files:**
- Create: `lib/storage/plan.ts`
- Create: `lib/storage/__tests__/plan.test.ts`

- [ ] **Step 1: Write failing planner tests**

Create `lib/storage/__tests__/plan.test.ts`:

```ts
import { describe, it, expect, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { seedStorageFixture } from '../../../tests/fixtures/storage'
import { buildGcPlan } from '../plan'
import type { ExecFileFn } from '../os-cleanup'

describe('storage planner', () => {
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
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test lib/storage/__tests__/plan.test.ts`

Expected: FAIL because `../plan` does not exist.

- [ ] **Step 3: Implement the planner**

Create `lib/storage/plan.ts`:

```ts
import fs from 'node:fs'
import path from 'node:path'
import { readAppVersion, RUNTIME_INCOMPLETE_MARKER } from '../kiosk/updater'
import {
  BLEACHBIT_ALLOWLIST,
  RETENTION,
  appDir,
  assetsDir,
  backupRoot,
  canvasAssetsDir,
  dbBackupsDir,
  mediaDir,
  runtimeBackupRoot,
  stagingRoot,
  stateFile,
  targetFreeBytes,
  trashRoot,
  uploadsDir,
} from './policy'
import { ageDays, dirStats, filesystemStats, listDirs, listFiles, pathStats } from './fs-utils'
import { countExpiredCanvasState, countOldHistory, readStorageDbRefs } from './db-refs'
import { preview, resolveAllowlist, listCleaners, type ExecFileFn } from './os-cleanup'
import type { GcCandidate, GcPlan, StorageRootName } from './types'

export interface PlanOptions {
  nowMs?: number
  exec?: ExecFileFn
}

function makeCandidate(
  input: Omit<GcCandidate, 'ageDays'> & { mtimeMs?: number; nowMs?: number },
): GcCandidate {
  const { nowMs = Date.now(), ...candidate } = input
  return {
    ...candidate,
    ageDays: candidate.mtimeMs ? ageDays(candidate.mtimeMs, nowMs) : 0,
  }
}

function updateCandidates(nowMs: number): GcCandidate[] {
  const candidates: GcCandidate[] = []
  const current = readAppVersion(appDir())
  for (const dir of listDirs(stagingRoot())) {
    if (path.basename(dir) === current) continue
    const stats = dirStats(dir)
    candidates.push(makeCandidate({
      path: dir,
      root: 'updates',
      bytes: stats.bytes,
      tier: 1,
      reason: 'staging is not the current version',
      provider: 'native',
      mtimeMs: stats.mtimeMs,
      nowMs,
    }))
  }
  for (const file of listFiles(stagingRoot())) {
    if (!file.endsWith('.tar.gz')) continue
    const stats = pathStats(file)
    candidates.push(makeCandidate({
      path: file,
      root: 'updates',
      bytes: stats.bytes,
      tier: 1,
      reason: 'staging archive',
      provider: 'native',
      mtimeMs: stats.mtimeMs,
      nowMs,
    }))
  }
  return candidates
}

function runtimeBackupCandidates(nowMs: number): GcCandidate[] {
  const completed = listDirs(runtimeBackupRoot())
    .filter((dir) => !fs.existsSync(path.join(dir, RUNTIME_INCOMPLETE_MARKER)))
    .map((dir) => ({ dir, stats: dirStats(dir) }))
    .sort((a, b) => b.stats.mtimeMs - a.stats.mtimeMs)
  const newest = completed[0]?.dir
  const cutoff = nowMs - RETENTION.runtimeSnapshotDays * 86_400_000
  return completed
    .filter(({ dir, stats }) => dir !== newest && stats.mtimeMs < cutoff)
    .map(({ dir, stats }) => makeCandidate({
      path: dir,
      root: 'updates',
      bytes: stats.bytes,
      tier: 1,
      reason: 'completed runtime snapshot beyond retention',
      provider: 'native',
      mtimeMs: stats.mtimeMs,
      nowMs,
    }))
}

function appBackupCandidates(): GcCandidate[] {
  const backups = listDirs(backupRoot())
    .map((dir) => ({ dir, stats: dirStats(dir) }))
    .sort((a, b) => b.stats.mtimeMs - a.stats.mtimeMs)
  let keep = backups[0]?.dir
  try {
    const state = JSON.parse(fs.readFileSync(stateFile(), 'utf8'))
    if (state?.lastBackup && backups.some((backup) => backup.dir === state.lastBackup)) keep = state.lastBackup
  } catch {}
  return backups
    .filter(({ dir }) => dir !== keep)
    .map(({ dir, stats }) => makeCandidate({
      path: dir,
      root: 'updates',
      bytes: stats.bytes,
      tier: 1,
      reason: 'app backup beyond last-known-good',
      provider: 'native',
      mtimeMs: stats.mtimeMs,
    }))
}

function dbBackupCandidates(): GcCandidate[] {
  const siblings = (base: string) => [base, `${base}-wal`, `${base}-shm`].filter((candidate) => fs.existsSync(candidate))
  const bases = listFiles(dbBackupsDir())
    .filter((file) => /^frame-.*\.db$/.test(path.basename(file)))
    .sort((a, b) => pathStats(b).mtimeMs - pathStats(a).mtimeMs)
  const keep = new Set<string>()
  for (const base of bases.slice(0, RETENTION.dbBackups)) {
    for (const file of siblings(base)) keep.add(file)
  }
  const candidates: GcCandidate[] = []
  for (const file of listFiles(dbBackupsDir())) {
    if (keep.has(file)) continue
    const stats = pathStats(file)
    candidates.push(makeCandidate({
      path: file,
      root: 'data',
      bytes: stats.bytes,
      tier: 1,
      reason: 'database backup beyond retention',
      provider: 'native',
      mtimeMs: stats.mtimeMs,
    }))
  }
  return candidates
}

function dbRowCandidates(nowMs: number): GcCandidate[] {
  const candidates: GcCandidate[] = []
  const historyCutoff = nowMs - RETENTION.historyDays * 86_400_000
  if (countOldHistory(historyCutoff) > 0) {
    candidates.push({
      path: 'sqlite://display_history/expired',
      root: 'data',
      bytes: 0,
      tier: 1,
      reason: 'display history beyond 7 days',
      ageDays: RETENTION.historyDays,
      provider: 'native',
    })
  }
  if (countExpiredCanvasState(nowMs) > 0) {
    candidates.push({
      path: 'sqlite://canvas_state/expired',
      root: 'data',
      bytes: 0,
      tier: 1,
      reason: 'expired canvas state with nothing pending',
      ageDays: RETENTION.historyDays,
      provider: 'native',
    })
  }
  return candidates
}

function trashCandidates(): GcCandidate[] {
  return listDirs(trashRoot()).map((dir) => {
    const stats = dirStats(dir)
    return makeCandidate({
      path: dir,
      root: 'trash',
      bytes: stats.bytes,
      tier: 1,
      reason: 'pending trash from an earlier GC run',
      provider: 'native',
      mtimeMs: stats.mtimeMs,
    })
  })
}

async function bleachbitCandidates(exec?: ExecFileFn): Promise<GcCandidate[]> {
  const available = await listCleaners(exec)
  const ids = resolveAllowlist(available).filter((id) => (BLEACHBIT_ALLOWLIST as readonly string[]).includes(id))
  const candidates: GcCandidate[] = []
  for (const id of ids) {
    const result = await preview(id, exec)
    if (result.bytes <= 0) continue
    candidates.push({
      path: id,
      root: 'bleachbit',
      bytes: result.bytes,
      tier: 1,
      reason: 'allowlisted OS cleanup',
      ageDays: 0,
      provider: 'bleachbit',
      cleanerId: id,
    })
  }
  return candidates
}

function orphanFileCandidates(dir: string, root: StorageRootName, reason: string, isReferenced: (name: string) => boolean, nowMs: number): GcCandidate[] {
  const cutoff = nowMs - RETENTION.orphanDays * 86_400_000
  const candidates: GcCandidate[] = []
  for (const file of listFiles(dir)) {
    const stats = pathStats(file)
    if (stats.mtimeMs >= cutoff || isReferenced(path.basename(file))) continue
    candidates.push(makeCandidate({
      path: file,
      root,
      bytes: stats.bytes,
      tier: 2,
      reason,
      provider: 'native',
      mtimeMs: stats.mtimeMs,
      nowMs,
    }))
  }
  return candidates
}

function tier2Candidates(nowMs: number): GcCandidate[] {
  const refs = readStorageDbRefs()
  if (!refs) return []
  const candidates: GcCandidate[] = []
  candidates.push(...orphanFileCandidates(uploadsDir(), 'data', 'upload has no database reference', (name) => refs.uploadNames.has(name), nowMs))
  candidates.push(...orphanFileCandidates(mediaDir(), 'data', 'media has no frame reference', (name) => refs.mediaNames.has(name), nowMs))
  candidates.push(
    ...orphanFileCandidates(
      canvasAssetsDir(),
      'data',
      'canvas asset has no active or pending state',
      (name) => refs.canvasHashes.has(name.replace(/\.[^.]+$/, '')),
      nowMs,
    ),
  )
  candidates.push(...orphanFileCandidates(assetsDir(), 'data', 'asset file has no registry row', (name) => refs.assetNames.has(name), nowMs))
  return candidates
}

export async function buildGcPlan(opts: PlanOptions = {}): Promise<GcPlan> {
  const nowMs = opts.nowMs ?? Date.now()
  const candidates = [
    ...updateCandidates(nowMs),
    ...runtimeBackupCandidates(nowMs),
    ...appBackupCandidates(),
    ...dbBackupCandidates(),
    ...dbRowCandidates(nowMs),
    ...trashCandidates(),
    ...(await bleachbitCandidates(opts.exec)),
    ...tier2Candidates(nowMs),
  ].sort((a, b) => a.tier - b.tier || b.ageDays - a.ageDays || a.path.localeCompare(b.path))

  const fsStats = filesystemStats(stagingRoot())
  return {
    generatedAt: new Date(nowMs).toISOString(),
    candidates,
    projectedBytes: candidates.reduce((sum, candidate) => sum + candidate.bytes, 0),
    targetBytes: targetFreeBytes(fsStats.totalBytes),
    freeBytes: fsStats.freeBytes,
  }
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm test lib/storage/__tests__/plan.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/storage/plan.ts lib/storage/__tests__/plan.test.ts
git commit -m "feat: add deterministic storage GC planner"
```

---

### Task 8: Apply cleanup under the shared lock

**Files:**
- Create: `lib/storage/apply.ts`
- Create: `lib/storage/__tests__/apply.test.ts`

- [ ] **Step 1: Write failing apply tests**

Create `lib/storage/__tests__/apply.test.ts`:

```ts
import { describe, it, expect, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { seedStorageFixture } from '../../../tests/fixtures/storage'
import { buildGcPlan } from '../plan'
import { applyGc } from '../apply'
import { acquireUpdateLock, lockFile } from '../../kiosk/updater'
import type { ExecFileFn } from '../os-cleanup'

describe('storage apply', () => {
  it('removes planned candidates, keeps protected paths, and clears trash', async () => {
    const fixture = await seedStorageFixture(fs.mkdtempSync(path.join(os.tmpdir(), 'mural-apply-')))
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
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test lib/storage/__tests__/apply.test.ts`

Expected: FAIL because `../apply` does not exist.

- [ ] **Step 3: Implement the applier**

Create `lib/storage/apply.ts`:

```ts
import fs from 'node:fs'
import path from 'node:path'
import { acquireUpdateLock, lockFile } from '../kiosk/updater'
import { deleteExpiredCanvasState, deleteOldHistory } from './db-refs'
import { dirStats, filesystemStats, listDirs, pathStats } from './fs-utils'
import { clean, type ExecFileFn } from './os-cleanup'
import {
  RETENTION,
  isNeverDeletePath,
  stagingRoot,
  targetFreeBytes,
  trashRoot,
} from './policy'
import { buildGcPlan } from './plan'
import type { GcCandidate, GcFailure, GcResult } from './types'

export interface ApplyOptions {
  plan?: Awaited<ReturnType<typeof buildGcPlan>>
  exec?: ExecFileFn
  nowMs?: number
}

function trashName(candidate: GcCandidate, index: number): string {
  return `${String(index).padStart(4, '0')}-${candidate.path.replace(/^[/\\]+/, '').replace(/[:/\\]+/g, '_')}`
}

function clearCompletedTrash(): void {
  const root = trashRoot()
  for (const dir of listDirs(root)) {
    const manifest = path.join(dir, 'plan.json')
    if (fs.existsSync(manifest)) fs.rmSync(dir, { recursive: true, force: true })
  }
}

export async function applyGc(opts: ApplyOptions = {}): Promise<GcResult> {
  const nowMs = opts.nowMs ?? Date.now()
  const lock = await acquireUpdateLock(lockFile())
  if (!lock) throw new Error('storage gc could not acquire update lock')

  try {
    const plan = opts.plan ?? (await buildGcPlan({ nowMs, exec: opts.exec }))
    const freeBefore = filesystemStats(stagingRoot()).freeBytes
    const targetBytes = targetFreeBytes(filesystemStats(stagingRoot()).totalBytes)
    // Spec §3: stop as soon as the target is reached; never delete beyond it.
    let removableNeeded = Math.max(0, targetBytes - freeBefore)

    const result: GcResult = {
      removedBytes: 0,
      removed: [],
      skipped: [],
      failures: [],
      bleachbitCleaners: [],
      freeBytesBefore: freeBefore,
      freeBytesAfter: freeBefore,
      exitCode: 0,
    }

    const native = plan.candidates.filter((candidate) => candidate.provider === 'native')
    const bleachbitIds = plan.candidates
      .filter((candidate) => candidate.provider === 'bleachbit' && candidate.cleanerId)
      .map((candidate) => candidate.cleanerId!)

    const batch = path.join(trashRoot(), `${nowMs}-${process.pid}`)
    fs.mkdirSync(batch, { recursive: true })
    fs.writeFileSync(
      path.join(batch, 'plan.json'),
      JSON.stringify({ generatedAt: plan.generatedAt, candidates: native }, null, 2),
      { mode: 0o600 },
    )

    const moved: string[] = []
    for (const [index, candidate] of native.entries()) {
      if (result.removedBytes >= removableNeeded) {
        result.skipped.push({ path: candidate.path, reason: 'free-space target reached' })
        continue
      }
      if (isNeverDeletePath(candidate.path)) {
        result.skipped.push({ path: candidate.path, reason: 'never-delete policy' })
        continue
      }

      try {
        if (candidate.path.startsWith('sqlite://display_history/')) {
          const deleted = deleteOldHistory(nowMs - RETENTION.historyDays * 86_400_000)
          if (!deleted) throw new Error('no expired history rows remained')
          result.removed.push(candidate)
          continue
        }
        if (candidate.path.startsWith('sqlite://canvas_state/')) {
          const deleted = deleteExpiredCanvasState(nowMs)
          if (!deleted) throw new Error('no expired canvas state rows remained')
          result.removed.push(candidate)
          continue
        }

        const stats = fs.existsSync(candidate.path) && fs.lstatSync(candidate.path).isDirectory()
          ? dirStats(candidate.path)
          : pathStats(candidate.path)
        if (!stats.files && !fs.existsSync(candidate.path)) throw new Error('candidate disappeared')
        if (candidate.mtimeMs && Math.abs(stats.mtimeMs - candidate.mtimeMs) > 1000) throw new Error('candidate changed since planning')
        if (candidate.bytes && stats.bytes !== candidate.bytes) throw new Error('candidate size changed since planning')

        const target = path.join(batch, trashName(candidate, index))
        fs.mkdirSync(path.dirname(target), { recursive: true })
        fs.renameSync(candidate.path, target)
        moved.push(target)
        result.removed.push(candidate)
        result.removedBytes += stats.bytes
      } catch (error) {
        result.failures.push({
          path: candidate.path,
          reason: error instanceof Error ? error.message : String(error),
        })
      }
    }

    for (const target of moved) {
      try {
        fs.rmSync(target, { recursive: true, force: true })
      } catch (error) {
        result.failures.push({
          path: target,
          reason: error instanceof Error ? error.message : String(error),
        })
      }
    }

    const freeAfterNative = filesystemStats(stagingRoot()).freeBytes
    if (freeAfterNative < targetBytes && bleachbitIds.length) {
      try {
        await clean(bleachbitIds, opts.exec)
        result.bleachbitCleaners = bleachbitIds
      } catch (error) {
        result.failures.push({
          path: bleachbitIds.join(','),
          reason: error instanceof Error ? error.message : String(error),
        })
      }
    }

    clearCompletedTrash()
    result.freeBytesAfter = filesystemStats(stagingRoot()).freeBytes
    result.exitCode = result.failures.length ? 3 : 0
    return result
  } finally {
    lock.release()
  }
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm test lib/storage/__tests__/apply.test.ts`

Expected: PASS, 2 tests.

- [ ] **Step 5: Commit**

```bash
git add lib/storage/apply.ts lib/storage/__tests__/apply.test.ts
git commit -m "feat: apply storage cleanup under update lock"
```

---

### Task 9: Wire the `mural storage` CLI and launcher

**Files:**
- Modify: `lib/kiosk/cli.ts`
- Create: `lib/kiosk/__tests__/storage-cli.test.ts`
- Modify: `install-kiosk.sh`
- Create: `tests/mural-launcher.test.ts`

- [ ] **Step 1: Write failing CLI tests**

Create `lib/kiosk/__tests__/storage-cli.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { runCli } from '../cli'
import type { ExecFileFn } from '../../storage/os-cleanup'
import { seedStorageFixture } from '../../../tests/fixtures/storage'

const exec: ExecFileFn = async (_file, args) => {
  if (args[0] === '--list-cleaners') return { stdout: 'apt.clean\n', stderr: '' }
  if (args[0] === '--preview') return { stdout: 'Preview: 1MB\n', stderr: '' }
  if (args[0] === '--clean') return { stdout: 'cleaned\n', stderr: '' }
  return { stdout: '', stderr: '' }
}

describe('mural storage CLI', () => {
  let root: string

  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'mural-cli-'))
    await seedStorageFixture(root)
    process.env.MURAL_CLI_ENTRY = '1'
    process.env.MURAL_TEST_TOTAL_BYTES = String(8 * 1024 ** 3)
    process.env.MURAL_TEST_FREE_BYTES = '0'
    process.env.KIOSK_CONFIG_PATH = path.join(root, 'kiosk.conf')
    fs.writeFileSync(process.env.KIOSK_CONFIG_PATH, 'KIOSK_PORT=3000\n')
  })

  it('reports storage as JSON', async () => {
    const result = await runCli(['storage', 'report', '--json'])
    expect(result.exitCode).toBe(0)
    const report = JSON.parse(result.stdout)
    expect(report.roots.map((entry: any) => entry.root)).toContain('updates')
    expect(report.bleachbit.cleaners).toEqual([])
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

  it('apply removes candidates with --yes', async () => {
    const orphan = path.join(process.env.FRAME_DATA_DIR!, 'uploads', 'orphan.png')
    const result = await runCli(['storage', 'gc', '--yes', '--json'])
    expect(result.exitCode).toBe(0)
    expect(fs.existsSync(orphan)).toBe(false)
    expect(JSON.parse(result.stdout).removedBytes).toBeGreaterThan(0)
  })

  it('does not expose storage on the legacy kiosk entry point', async () => {
    delete process.env.MURAL_CLI_ENTRY
    const result = await runCli(['storage', 'report'])
    expect(result.exitCode).toBe(2)
    expect(result.stderr).toContain('unknown command')
  })
})
```

Create `tests/mural-launcher.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

describe('mural launcher installer', () => {
  it('installs a mural entry point that uses the same CLI runner', () => {
    const script = fs.readFileSync(path.join(process.cwd(), 'install-kiosk.sh'), 'utf8')
    expect(script).toContain('/usr/local/bin/mural')
    expect(script).toContain('MURAL_CLI_ENTRY=1')
    expect(script).toContain('KIOSK_CLI_ENTRY=1')
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run:

```bash
pnpm test lib/kiosk/__tests__/storage-cli.test.ts tests/mural-launcher.test.ts
```

Expected: FAIL because storage dispatch and launcher do not exist.

- [ ] **Step 3: Add imports and storage command to `lib/kiosk/cli.ts`**

At the top of `lib/kiosk/cli.ts`, add after existing imports:

```ts
import { buildStorageReport } from '../storage/report'
import { buildGcPlan } from '../storage/plan'
import { applyGc } from '../storage/apply'
```

Add this function before `export async function runCli`:

```ts
function formatStorageReport(report: Awaited<ReturnType<typeof buildStorageReport>>): string {
  const lines = [
    `free: ${report.freeBytes} bytes`,
    `target: ${report.targetBytes} bytes`,
    `bleachbit: ${report.bleachbit.available ? report.bleachbit.cleaners.join(', ') : 'unavailable'}`,
    'roots:',
    ...report.roots.map((root) => `  ${root.root}: ${root.bytes} bytes in ${root.files} files (${root.path})`),
    `runtime: ${report.runtime.bytes} bytes in ${report.runtime.files} files (${report.runtime.path})`,
    `trash: ${report.trash.length} pending batch(es)`,
  ]
  return lines.join('\n')
}

function formatGcPlan(plan: Awaited<ReturnType<typeof buildGcPlan>>): string {
  if (!plan.candidates.length) return 'no cleanup candidates'
  return [
    `${plan.candidates.length} candidate(s), projected ${plan.projectedBytes} bytes`,
    ...plan.candidates.map((candidate) =>
      `  tier ${candidate.tier} ${candidate.provider} ${candidate.path}: ${candidate.bytes} bytes (${candidate.reason})`,
    ),
  ].join('\n')
}

function formatGcResult(result: Awaited<ReturnType<typeof applyGc>>): string {
  const lines = [
    `removed: ${result.removedBytes} bytes`,
    `free: ${result.freeBytesBefore} -> ${result.freeBytesAfter} bytes`,
    `bleachbit: ${result.bleachbitCleaners.join(', ') || 'none'}`,
    `skipped: ${result.skipped.length}`,
    `failures: ${result.failures.length}`,
  ]
  for (const failure of result.failures) lines.push(`  failure ${failure.path}: ${failure.reason}`)
  return lines.join('\n')
}

async function cmdStorage(ctx: Ctx, subcommand: string, args: string[]): Promise<number> {
  if (subcommand === 'report') {
    const report = await buildStorageReport()
    out(ctx, ctx.json ? JSON.stringify(report, null, 2) : formatStorageReport(report))
    return 0
  }
  if (subcommand === 'gc') {
    const dryRun = args.includes('--dry-run')
    if (dryRun && ctx.yes) {
      err(ctx, 'use --dry-run or --yes, not both')
      return 2
    }
    const plan = await buildGcPlan()
    if (dryRun) {
      out(ctx, ctx.json ? JSON.stringify(plan, null, 2) : formatGcPlan(plan))
      return 0
    }
    if (!ctx.yes) {
      err(ctx, 'storage gc requires --dry-run or --yes')
      return 2
    }
    const result = await applyGc({ plan })
    out(ctx, ctx.json ? JSON.stringify(result, null, 2) : formatGcResult(result))
    return result.exitCode
  }
  err(ctx, `unknown storage subcommand: ${subcommand}`)
  return 2
}
```

- [ ] **Step 4: Enable mural mode in `runCli`**

Change the start of `runCli` from:

```ts
export async function runCli(argv: string[]): Promise<RunResult> {
  const ctx: Ctx = { argv: [...argv], stdout: [], stderr: [], json: false, yes: false }
```

to:

```ts
export async function runCli(argv: string[]): Promise<RunResult> {
  const muralMode = process.env.MURAL_CLI_ENTRY === '1'
  const ctx: Ctx = { argv: [...argv], stdout: [], stderr: [], json: false, yes: false }
```

Change every `out(ctx, helpText())` call to `out(ctx, helpText(muralMode))`.

Add this branch immediately before the `cmd === 'uninstall'` branch:

```ts
    } else if (cmd === 'storage') {
      if (!muralMode) {
        err(ctx, 'unknown command: storage (use mural storage)')
        code = 2
      } else {
        code = await cmdStorage(ctx, args[1] || 'report', args.slice(2))
      }
```

- [ ] **Step 5: Update help text**

Change `function helpText(): string {` to `function helpText(muralMode = false): string {`, change the first line of the returned string from `` `kiosk - Digital frame management CLI `` to:

```ts
  return `${muralMode ? 'mural' : 'kiosk'} - Digital frame management CLI
```

Change the usage line from `` Usage: kiosk <command> [subcommand] [options] `` to:

```ts
 Usage: ${muralMode ? 'mural' : 'kiosk'} <command> [subcommand] [options]
```

Inside the `Top-level:` section, add these lines after `doctor`:

```ts
  storage report [--json]             Report disk use and cleanup candidates
  storage gc --dry-run [--json]       Plan cleanup without deleting
  storage gc --yes [--json]           Apply cleanup after confirmation
```

The `storage` lines may appear only when `muralMode` is true; wrap them in `${muralMode ? ` ... ` : ''}` if the existing help layout requires it. Replace the `kiosk` prefix in the `Examples:` block with `${muralMode ? 'mural' : 'kiosk'}` too.

- [ ] **Step 6: Install the mural launcher**

In `install-kiosk.sh`, replace `t_install_cli()` with a version that writes both wrappers:

```bash
t_install_cli() {
    install -d -m 0755 /usr/local/bin
    for name in kiosk mural; do
        cat > "/usr/local/bin/${name}" <<'CLI_EOF'
#!/bin/sh
export KIOSK_CONFIG_PATH=/etc/kiosk/kiosk.conf
export KIOSK_CLI_ENTRY=1
if [ "$(basename "$0")" = mural ]; then
    export MURAL_CLI_ENTRY=1
else
    unset MURAL_CLI_ENTRY
fi
APP_DIR="${DSCOS_APP_DIR:-/opt/dscos}"
if [ -f /usr/local/lib/kiosk/build/kiosk/cli.js ]; then
    NODE_PATH="${APP_DIR}/node_modules" exec /usr/bin/node /usr/local/lib/kiosk/build/kiosk/cli.js "$@"
elif command -v tsx >/dev/null 2>&1; then
    exec tsx "${APP_DIR}/lib/kiosk/cli.ts" "$@"
elif command -v npx >/dev/null 2>&1; then
    exec npx --yes tsx "${APP_DIR}/lib/kiosk/cli.ts" "$@"
else
    echo "tsx is required to run the CLI" >&2
    exit 1
fi
CLI_EOF
        chmod 0755 "/usr/local/bin/${name}"
    done
    build_kiosk_cli
}
```

- [ ] **Step 7: Run the tests**

Run:

```bash
pnpm test lib/kiosk/__tests__/storage-cli.test.ts tests/mural-launcher.test.ts
```

Expected: PASS. The report test expects `bleachbit.cleaners` to be empty because that CLI test does not inject the fake BleachBit executable into the real adapter.

- [ ] **Step 8: Commit**

```bash
git add lib/kiosk/cli.ts lib/kiosk/__tests__/storage-cli.test.ts install-kiosk.sh tests/mural-launcher.test.ts
git commit -m "feat: add mural storage CLI and launcher"
```

---

### Task 10: Add BleachBit to the installer and add the free-space update gate

**Files:**
- Modify: `install-kiosk.sh`
- Modify: `lib/kiosk/cli.ts`
- Modify: `lib/kiosk/__tests__/update-command.test.ts`

- [ ] **Step 1: Write failing installer and update tests**

In `tests/mural-launcher.test.ts`, add this test:

```ts
  it('installs BleachBit as a system package', () => {
    const script = fs.readFileSync(path.join(process.cwd(), 'install-kiosk.sh'), 'utf8')
    const match = script.match(/PACKAGES=\(([\s\S]*?)\)/)
    expect(match?.[1]).toMatch(/\bbleachbit\b/)
  })
```

In `lib/kiosk/__tests__/update-command.test.ts`, add this test inside the existing describe block:

```ts
  it('refuses apply below the free-space target before staging', async () => {
    const h = setupHarness()
    process.env.MURAL_TEST_TOTAL_BYTES = String(8 * 1024 ** 3)
    process.env.MURAL_TEST_FREE_BYTES = String(1024 ** 3)
    const result = await runCli(['update', 'apply', h.version, '--yes'])
    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain('free space')
    expect(result.stderr).toContain('mural storage gc')
    expect(fs.existsSync(path.join(h.updateRoot, 'staging', h.version))).toBe(false)
  })
```

Also add `MURAL_TEST_TOTAL_BYTES: process.env.MURAL_TEST_TOTAL_BYTES` and `MURAL_TEST_FREE_BYTES: process.env.MURAL_TEST_FREE_BYTES` to the `originalEnv` object at the top of the file so the existing `afterEach` restores them. The harness fields are `h.version` and `h.updateRoot`.

- [ ] **Step 2: Run tests to verify they fail**

Run:

```bash
pnpm test tests/mural-launcher.test.ts lib/kiosk/__tests__/update-command.test.ts
```

Expected: FAIL because BleachBit is not in `PACKAGES` and no free-space gate exists.

- [ ] **Step 3: Add BleachBit to the installer package list**

In `install-kiosk.sh`, change the `PACKAGES=(` array to include `bleachbit` next to `cron`:

```bash
PACKAGES=(
    xserver-xorg-core xserver-xorg-input-libinput xauth
    x11-xserver-utils x11-utils
    openbox
    surf
    cron
    bleachbit
    dbus-x11 dbus-user-session
    curl ca-certificates
    fonts-dejavu-core fonts-noto-color-emoji
    systemd-timesyncd
    git
    build-essential python3
)
```

- [ ] **Step 4: Add the free-space guard to `applyUpdate`**

At the top of `lib/kiosk/cli.ts`, add:

```ts
import { filesystemStats } from '../storage/fs-utils'
import { targetFreeBytes } from '../storage/policy'
```

In `applyUpdate`, insert this block immediately after the `version` is resolved and before `const appDir = ...`:

```ts
  const space = filesystemStats(process.env.KIOSK_UPDATE_ROOT || '/var/lib/dscos-updates')
  const requiredFree = targetFreeBytes(space.totalBytes)
  if (space.freeBytes < requiredFree) {
    err(ctx, `not enough free space: ${space.freeBytes} bytes available, ${requiredFree} required; run mural storage gc`)
    return 1
  }
```

- [ ] **Step 5: Confirm staging is already consumed**

`switchRelease` renames `staging` into `appDir` on success, so no extra delete is needed. Do not add a redundant `rmSync` here. Staging directories from failed updates are handled by the GC planner's `staging is not the current version` candidate.

- [ ] **Step 6: Run tests**

Run:

```bash
pnpm test tests/mural-launcher.test.ts lib/kiosk/__tests__/update-command.test.ts
```

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add install-kiosk.sh lib/kiosk/cli.ts lib/kiosk/__tests__/update-command.test.ts tests/mural-launcher.test.ts
git commit -m "feat: add BleachBit dependency and update free-space gate"
```

---

### Task 11: Shrink the installed runtime and release archive

**Files:**
- Modify: `lib/release/archive.ts`
- Create: `lib/release/__tests__/runtime-shrink.test.ts`

- [ ] **Step 1: Write failing packaging tests**

Create `lib/release/__tests__/runtime-shrink.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createReleaseArchive, verifyReleaseArchive } from '../archive'
import { pruneRuntimeExcludes, isDevelopmentOnly } from '../../storage/runtime-manifest'

describe('runtime shrink packaging', () => {
  it('excludes development files from a release archive', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mural-pack-'))
    const out = path.join(root, 'dist')
    const git = (args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'pipe' })
    git(['init', '-q'])
    git(['config', 'user.email', 'test@example.com'])
    git(['config', 'user.name', 'Release Test'])
    fs.mkdirSync(path.join(root, '.next'), { recursive: true })
    fs.mkdirSync(path.join(root, 'docs'), { recursive: true })
    fs.mkdirSync(path.join(root, 'tests'), { recursive: true })
    fs.mkdirSync(path.join(root, 'lib', 'kiosk'), { recursive: true })
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ version: '9.9.9' }))
    fs.writeFileSync(path.join(root, 'pnpm-lock.yaml'), 'lockfileVersion: "9.0"\n')
    fs.writeFileSync(path.join(root, 'next.config.mjs'), '')
    fs.writeFileSync(path.join(root, 'install-kiosk.sh'), '')
    fs.writeFileSync(path.join(root, 'lib', 'kiosk', 'cli.ts'), '// cli\n')
    fs.writeFileSync(path.join(root, '.next', 'BUILD_ID'), 'build')
    fs.writeFileSync(path.join(root, 'docs', 'guide.md'), 'docs')
    fs.writeFileSync(path.join(root, 'tests', 'x.test.ts'), 'test')
    fs.writeFileSync(path.join(root, 'lib.js.map'), '{}')
    git(['add', '.'])
    git(['commit', '-qm', 'fixture'])

    const archive = createReleaseArchive({ root, version: '9.9.9', outDir: out })
    expect(archive.entries).toContain('.next/BUILD_ID')
    expect(archive.entries).toContain('install-kiosk.sh')
    expect(archive.entries.some((entry) => entry.startsWith('docs/'))).toBe(false)
    expect(archive.entries.some((entry) => entry.startsWith('tests/'))).toBe(false)
    expect(archive.entries.some((entry) => entry.endsWith('.map'))).toBe(false)
  })

  it('prunes excluded files from an installed tree', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mural-prune-'))
    fs.mkdirSync(path.join(root, 'docs'), { recursive: true })
    fs.mkdirSync(path.join(root, 'lib'), { recursive: true })
    fs.writeFileSync(path.join(root, 'docs', 'a.md'), 'docs')
    fs.writeFileSync(path.join(root, 'lib', 'a.ts'), 'code')
    const removed = pruneRuntimeExcludes(root)
    expect(removed).toContain('docs/a.md')
    expect(fs.existsSync(path.join(root, 'docs', 'a.md'))).toBe(false)
    expect(fs.existsSync(path.join(root, 'lib', 'a.ts'))).toBe(true)
    expect(isDevelopmentOnly('lib/a.ts')).toBe(false)
  })

  it('rejects development-only entries during verification', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mural-verify-'))
    const archive = path.join(root, 'bad.tar.gz')
    const src = path.join(root, 'src')
    for (const dir of ['docs', '.next', 'lib/kiosk']) fs.mkdirSync(path.join(src, dir), { recursive: true })
    fs.writeFileSync(path.join(src, 'package.json'), JSON.stringify({ version: '9.9.9' }))
    fs.writeFileSync(path.join(src, 'pnpm-lock.yaml'), 'lockfileVersion: "9.0"\n')
    fs.writeFileSync(path.join(src, 'next.config.mjs'), '')
    fs.writeFileSync(path.join(src, 'install-kiosk.sh'), '')
    fs.writeFileSync(path.join(src, 'lib', 'kiosk', 'cli.ts'), '// cli\n')
    fs.writeFileSync(path.join(src, '.next', 'BUILD_ID'), 'build')
    fs.writeFileSync(path.join(src, 'docs', 'a.md'), 'docs')
    execFileSync('tar', ['-czf', archive, '-C', src, '.'])
    expect(() => verifyReleaseArchive({ path: archive, version: '9.9.9' })).toThrow(/development-only/)
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test lib/release/__tests__/runtime-shrink.test.ts`

Expected: FAIL because packaging does not prune or reject development-only files.

- [ ] **Step 3: Modify the release archive module**

Add this import at the top of `lib/release/archive.ts`:

```ts
import { isDevelopmentOnly, pruneRuntimeExcludes } from '../storage/runtime-manifest'
```

In `verifyReleaseArchive`, add this check inside the loop that validates `FORBIDDEN_PREFIXES`:

```ts
    if (isDevelopmentOnly(entry)) {
      throw new ReleaseError(`release archive contains a development-only path: ${entry}`)
    }
```

In `createReleaseArchive`, change this sequence:

```ts
    execFileSync('tar', ['-xf', sourceTar, '-C', sourceDir], { stdio: 'pipe' })
    copyBuildOutput(root, path.join(sourceDir, '.next'))
```

to:

```ts
    execFileSync('tar', ['-xf', sourceTar, '-C', sourceDir], { stdio: 'pipe' })
    pruneRuntimeExcludes(sourceDir)
    copyBuildOutput(root, path.join(sourceDir, '.next'))
```

- [ ] **Step 4: Install production dependencies only during update apply**

In `lib/kiosk/cli.ts`, change:

```ts
      const r = execCmdLong('pnpm', ['install', '--frozen-lockfile', '--dir', staging])
```

to:

```ts
      const r = execCmdLong('pnpm', ['install', '--frozen-lockfile', '--prod', '--dir', staging])
```

- [ ] **Step 5: Run the tests and full release check**

Run:

```bash
pnpm test lib/release/__tests__/runtime-shrink.test.ts lib/release/__tests__/archive.test.ts
pnpm build
pnpm release:check
```

Expected: all PASS.

- [ ] **Step 6: Commit**

```bash
git add lib/release/archive.ts lib/release/__tests__/runtime-shrink.test.ts lib/kiosk/cli.ts
git commit -m "feat: shrink release runtime"
```

---

### Task 12: Add after evidence and operator documentation

**Files:**
- Create: `scripts/storage-evidence.ts`
- Modify: `docs/kiosk-cli.md`
- Modify: `docs/operations.md`

- [ ] **Step 1: Write the after-evidence script**

Create `scripts/storage-evidence.ts`:

```ts
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { seedStorageFixture } from '../tests/fixtures/storage'
import { buildStorageReport } from '../lib/storage/report'
import { buildGcPlan } from '../lib/storage/plan'
import { applyGc } from '../lib/storage/apply'

const mode = process.argv[2] || 'after'
const root = process.env.MURAL_EVIDENCE_ROOT || path.join(os.tmpdir(), `mural-storage-evidence-${mode}-${process.pid}`)
await seedStorageFixture(root)

process.env.MURAL_TEST_TOTAL_BYTES = String(8 * 1024 ** 3)
process.env.MURAL_TEST_FREE_BYTES = '0'

const before = await buildStorageReport()
const plan = await buildGcPlan({ nowMs: Date.now() })
const result = await applyGc({ plan, nowMs: Date.now() })
const after = await buildStorageReport()

const evidenceDir = 'docs/evidence/storage'
const version = JSON.parse(fs.readFileSync('package.json', 'utf8')).version
const outDir = path.join(evidenceDir, `release-${mode}`)
fs.mkdirSync(evidenceDir, { recursive: true })
execFileSync('pnpm', ['release:package', version, '--out', outDir], { stdio: 'inherit' })
const archive = fs.readdirSync(outDir).find((name) => name.endsWith('.tar.gz'))
const archivePath = archive ? path.join(outDir, archive) : ''
const entries = execFileSync('tar', ['-tzf', archivePath], { encoding: 'utf8' })
  .split('\n')
  .map((line) => line.replace(/^\.\//, '').replace(/\/$/, ''))
  .filter(Boolean)

const evidence = {
  capturedAt: new Date().toISOString(),
  mode,
  before,
  plan,
  result,
  after,
  releaseArchiveBytes: archivePath ? fs.statSync(archivePath).size : 0,
  releaseArchiveEntries: entries.length,
  releaseArchivePath: archivePath,
  developmentOnlyEntries: entries.filter((entry) =>
    entry.startsWith('docs/') || entry.startsWith('tests/') || entry.includes('/__tests__/') || entry.endsWith('.map'),
  ),
}

fs.rmSync(outDir, { recursive: true, force: true })
fs.writeFileSync(path.join(evidenceDir, `${mode}.json`), JSON.stringify(evidence, null, 2) + '\n')
process.stdout.write(JSON.stringify({ mode, removedBytes: result.removedBytes, failures: result.failures.length }, null, 2) + '\n')
```

- [ ] **Step 2: Capture after evidence**

Run:

```bash
pnpm build
node --import tsx scripts/storage-evidence.ts after
node -e "const b=require('./docs/evidence/storage/before.json'),a=require('./docs/evidence/storage/after.json'); console.log(JSON.stringify({beforeArchiveBytes:b.releaseArchiveBytes,afterArchiveBytes:a.releaseArchiveBytes,beforeDevEntries:b.developmentOnlyEntries.length,afterDevEntries:a.developmentOnlyEntries.length,removedBytes:a.result.removedBytes,failures:a.result.failures.length},null,2))"
```

Expected:

- `docs/evidence/storage/after.json` has `result.removedBytes > 0`.
- `afterArchiveBytes < beforeArchiveBytes` and `afterDevEntries` is `0` while `beforeDevEntries` is greater than `0`.
- If the after archive is not smaller, remove `bleachbit` from `PACKAGES` in `install-kiosk.sh`, revert that installer test, commit the fallback, and rerun this step. Do not claim a smaller runtime without the measured pair.

- [ ] **Step 3: Document operator commands in `docs/kiosk-cli.md`**

Add this section before the update section:

```md
## Storage management

`mural` is the new CLI entry point. The legacy `kiosk` binary remains available, but storage commands live only on `mural`.

- `mural storage report [--json]` shows free space, target space, bytes by root, installed runtime bytes, BleachBit availability, and pending trash batches. It does not write.
- `mural storage gc --dry-run [--json]` prints every candidate, its tier, provider, reason, and projected bytes. It does not write.
- `mural storage gc --yes [--json]` acquires the update lock, rechecks candidates, moves native paths into same-filesystem trash, removes that trash, then runs allowlisted BleachBit cleanup if more space is needed.

GC is manual. No timer or daemon runs it. The default target is 2 GiB free on an 8 GB device, or 20 percent of total space capped at 2 GiB on other filesystems.

Tier 1 reclaims stale update staging, completed runtime snapshots older than 7 days except the newest, app backups beyond the last-known-good copy, database backups beyond the 3 newest, display history older than 7 days, expired canvas state, previous trash batches, and allowlisted OS caches. Tier 2 adds uploads, media, canvas assets, and asset files older than 30 days with no database reference.

The live database, current `/opt/dscos`, `state.json`, `lock.db`, incomplete runtime snapshots, `/etc/kiosk/kiosk.conf`, `/etc/dscos/frame.env`, the minimum backup set, and referenced content are never deleted.

Exit codes: 0 success, 1 runtime error or lock contention, 2 usage or missing `--yes`, 3 apply finished with candidate failures. If power is lost after rename, the next `report` lists pending trash and the next successful `gc --yes` removes it.
```

- [ ] **Step 4: Document operational policy in `docs/operations.md`**

Add this section:

```md
## Storage GC

Run `mural storage report` before cleanup and `mural storage gc --dry-run` before applying. Keep the dry-run JSON with maintenance records.

The installer adds BleachBit from Debian. The CLI invokes only `apt.clean`, `apt.autoclean`, `system.tmp`, `system.rotated_logs`, `system.trash`, and `thumbnails.cache`, after resolving those IDs from `bleachbit --list-cleaners`. It never uses shredding, free-space wiping, presets, wildcards, or `--all-but-warning`.

Runtime and OS cleanup share the update lock. Updates refuse to stage below the 2 GiB target and point the operator to `mural storage gc`.

Fixture tests prove classification, retention, and two-phase trash. A real Dell Wyse 3040 run is required before release to verify eMMC behavior, installed layout, BleachBit cleaner IDs on the Debian image, and update headroom.
```

- [ ] **Step 5: Run all checks**

Run:

```bash
pnpm test
pnpm build
pnpm release:check
```

Expected: all PASS.

- [ ] **Step 6: Commit**

```bash
git add scripts/storage-evidence.ts docs/kiosk-cli.md docs/operations.md docs/evidence/storage/after.json
git commit -m "docs: document mural storage GC and capture evidence"
```

---

## Self-review checklist

- [ ] Spec coverage: report, dry run, apply, tiers, retention, never-delete, lock, trash, BleachBit, installed-runtime shrink, docs, and evidence each have a task.
- [ ] Placeholder scan: no `TBD`, `TODO`, "fill in", or unspecified helper remains. Verified against the current `cli.ts`, `updater.ts`, `archive.ts`, SQLite schema, and installer.
- [ ] Type consistency: `GcCandidate`, `GcPlan`, and `GcResult` fields match across `types.ts`, `plan.ts`, `apply.ts`, and the CLI formatters. `makeCandidate` drops its internal `nowMs` before returning.
- [ ] Test ordering: fixtures redirect SQLite through the call-time path change and reset the cached handle; all fixture files use numeric millisecond timestamps and `canvas-asset:<hash>` refs.
- [ ] Evidence paths: only `docs/evidence/storage/*.json` are committed; `.artifacts/` is gitignored and package archives are deleted after measurement.
- [ ] Naming: new public names use `mural`; legacy paths and commands stay as specified for the separate rebrand.
- [ ] Safety: dry run and report never write; apply requires `--yes`, the update lock, and path revalidation. Staging cleanup after a successful update relies on `switchRelease`'s rename, not a redundant delete.
