import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { getSqlitePath, getSqliteRaw, resetSqliteDb } from '../sqlite'

describe('sqlite path resolution', () => {
  let root: string
  let originalDbPath: string | undefined

  beforeEach(() => {
    originalDbPath = process.env.FRAME_DB_PATH
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'mural-sqlite-'))
  })

  afterEach(() => {
    try { getSqliteRaw().close() } catch {}
    resetSqliteDb()
    if (originalDbPath === undefined) delete process.env.FRAME_DB_PATH
    else process.env.FRAME_DB_PATH = originalDbPath
    if (root) fs.rmSync(root, { recursive: true, force: true })
  })

  it('reopens at the current FRAME_DB_PATH when it changes', () => {
    const pathA = path.join(root, 'a.db')
    const pathB = path.join(root, 'b.db')
    process.env.FRAME_DB_PATH = pathA
    resetSqliteDb()

    const rawA = getSqliteRaw()
    rawA.exec('CREATE TABLE marker (id INTEGER PRIMARY KEY)')
    expect(getSqlitePath()).toBe(pathA)

    process.env.FRAME_DB_PATH = pathB
    expect(getSqlitePath()).toBe(pathB)

    const rawB = getSqliteRaw()
    expect(rawB).not.toBe(rawA)
    const marker = rawB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'marker'").get()
    expect(marker).toBeUndefined()
  })
})
