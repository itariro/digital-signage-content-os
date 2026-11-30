import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import * as schema from './schema.sqlite'
import path from 'node:path'

function resolvedPaths() {
  const DATA_DIR = process.env.FRAME_DATA_DIR || `${process.cwd()}/.data`
  return { DATA_DIR, DB_PATH: process.env.FRAME_DB_PATH || path.join(DATA_DIR, 'frame.db') }
}

let _db: ReturnType<typeof drizzle> | null = null
let _raw: Database.Database | null = null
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

export function resetSqliteDb() { _db = null; _raw = null; cachedPath = null }
