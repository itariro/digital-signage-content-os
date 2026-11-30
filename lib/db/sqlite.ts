import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import * as schema from './schema.sqlite'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

function resolvedPaths() {
  const DATA_DIR = process.env.FRAME_DATA_DIR || `${process.cwd()}/.data`
  return { DATA_DIR, DB_PATH: process.env.FRAME_DB_PATH || path.join(DATA_DIR, 'frame.db') }
}

let _db: ReturnType<typeof drizzle> | null = null
let _raw: Database.Database | null = null
let cachedPath: string | null = null
let _readOnly: Database.Database | null = null
let readOnlyPath: string | null = null
let readOnlyDir: string | null = null
let readOnlyFingerprint: string | null = null

const READ_ONLY_SNAPSHOT_ATTEMPTS = 5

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

function readOnlyFingerprintFor(dbPath: string): string {
  return [dbPath, `${dbPath}-wal`].map((file) => {
    try {
      const stat = fs.statSync(/* turbopackIgnore: true */ file)
      return `${stat.size}:${stat.mtimeMs}`
    } catch {
      return 'none'
    }
  }).join('|')
}

function closeReadOnly(): void {
  if (_readOnly) {
    try { _readOnly.close() } catch {}
  }
  if (readOnlyDir) {
    try { fs.rmSync(/* turbopackIgnore: true */ readOnlyDir, { recursive: true, force: true }) } catch {}
  }
  _readOnly = null
  readOnlyPath = null
  readOnlyDir = null
  readOnlyFingerprint = null
}

// The exit listener holds the module-level handle, so it also closes a handle
// opened after a resetSqliteDb() call.
process.once('exit', closeReadOnly)

function copyReadOnlySnapshot(dbPath: string, dir: string): string {
  const copyPath = path.join(dir, path.basename(dbPath))
  fs.copyFileSync(/* turbopackIgnore: true */ dbPath, copyPath)
  // Skip -shm: SQLite rebuilds it in the private directory from the copied WAL.
  const walPath = `${dbPath}-wal`
  if (fs.existsSync(/* turbopackIgnore: true */ walPath)) {
    fs.copyFileSync(/* turbopackIgnore: true */ walPath, `${copyPath}-wal`)
  }
  return copyPath
}

export function getSqliteReadOnly(): Database.Database | null {
  const { DB_PATH } = resolvedPaths()
  const fingerprint = readOnlyFingerprintFor(DB_PATH)
  if (_readOnly && readOnlyPath === DB_PATH && readOnlyFingerprint === fingerprint) return _readOnly
  closeReadOnly()
  if (!fs.existsSync(/* turbopackIgnore: true */ DB_PATH)) return null

  // A read-only connection to a WAL database still writes to its -shm file.
  // Read from a private copy so dry runs never touch the live database files.
  // Copy under a before/after fingerprint check so a concurrent writer cannot
  // leave us with a half-updated snapshot that looks current.
  let lastError = 'the source files changed while copying'
  for (let attempt = 1; attempt <= READ_ONLY_SNAPSHOT_ATTEMPTS; attempt++) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mural-sqlite-readonly-'))
    let keep = false
    try {
      const before = readOnlyFingerprintFor(DB_PATH)
      const copyPath = copyReadOnlySnapshot(DB_PATH, dir)
      const after = readOnlyFingerprintFor(DB_PATH)
      if (before !== after) continue
      // The copy is private, so opening it writable lets SQLite rebuild -shm
      // there. query_only stops any accidental writes to the snapshot itself.
      const sqlite = new Database(copyPath, { fileMustExist: true })
      try {
        sqlite.pragma('query_only = ON')
      } catch (error) {
        sqlite.close()
        throw error
      }
      _readOnly = sqlite
      readOnlyPath = DB_PATH
      readOnlyDir = dir
      readOnlyFingerprint = after
      keep = true
      return _readOnly
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error)
    } finally {
      if (!keep) {
        try { fs.rmSync(/* turbopackIgnore: true */ dir, { recursive: true, force: true }) } catch {}
      }
    }
  }
  throw new Error(
    `Unable to take a stable read-only snapshot of ${DB_PATH} after ${READ_ONLY_SNAPSHOT_ATTEMPTS} attempts: ${lastError}`,
  )
}

export function resetSqliteDb() {
  _db = null
  _raw = null
  cachedPath = null
  closeReadOnly()
}
