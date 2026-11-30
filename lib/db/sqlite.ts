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
      const stat = fs.statSync(file)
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
    try { fs.rmSync(readOnlyDir, { recursive: true, force: true }) } catch {}
  }
  _readOnly = null
  readOnlyPath = null
  readOnlyDir = null
  readOnlyFingerprint = null
}

export function getSqliteReadOnly(): Database.Database | null {
  const { DB_PATH } = resolvedPaths()
  const fingerprint = readOnlyFingerprintFor(DB_PATH)
  if (_readOnly && readOnlyPath === DB_PATH && readOnlyFingerprint === fingerprint) return _readOnly
  closeReadOnly()
  if (!fs.existsSync(DB_PATH)) return null
  // A read-only connection to a WAL database still writes to its -shm file.
  // Read from a private copy so dry runs never touch the live database files.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mural-sqlite-readonly-'))
  const copyPath = path.join(dir, path.basename(DB_PATH))
  fs.copyFileSync(DB_PATH, copyPath)
  for (const suffix of ['-wal', '-shm']) {
    const source = `${DB_PATH}${suffix}`
    if (fs.existsSync(source)) fs.copyFileSync(source, `${copyPath}${suffix}`)
  }
  const sqlite = new Database(copyPath, { readonly: true, fileMustExist: true })
  sqlite.pragma('query_only = ON')
  _readOnly = sqlite
  readOnlyPath = DB_PATH
  readOnlyDir = dir
  readOnlyFingerprint = fingerprint
  return _readOnly
}

export function resetSqliteDb() {
  _db = null
  _raw = null
  cachedPath = null
  closeReadOnly()
}
