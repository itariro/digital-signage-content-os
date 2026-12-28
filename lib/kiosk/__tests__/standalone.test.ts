import { describe, it, expect, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  prepareStandalone,
  linkRuntimeNodeModules,
  ensureStandaloneCache,
  cleanPackageCaches,
  standaloneDir,
} from '../standalone'

const roots: string[] = []

function makeRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'standalone-'))
  roots.push(root)
  return root
}

function write(file: string, body: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, body)
}

function makeBuild(appDir: string): void {
  write(path.join(appDir, 'package.json'), JSON.stringify({ version: '1.0.0' }))
  write(path.join(appDir, '.next/standalone/server.js'), '// server\n')
  write(
    path.join(appDir, '.next/standalone/node_modules/.pnpm/better-sqlite3@13.0.3/node_modules/better-sqlite3/package.json'),
    JSON.stringify({ name: 'better-sqlite3', version: '13.0.3' }),
  )
  write(path.join(appDir, '.next/static/chunks/app.js'), 'chunk')
  write(path.join(appDir, 'public/logo.svg'), '<svg/>')
  write(path.join(appDir, 'drizzle/sqlite/0000_init.sql'), 'CREATE TABLE t (id TEXT);')
  write(
    path.join(appDir, 'node_modules/.pnpm/drizzle-orm@0.45.4/node_modules/drizzle-orm/package.json'),
    JSON.stringify({ name: 'drizzle-orm', version: '0.45.4' }),
  )
  write(
    path.join(appDir, 'node_modules/.pnpm/drizzle-orm@0.45.4/node_modules/drizzle-orm/index.cjs'),
    'module.exports = {}\n',
  )
  fs.mkdirSync(path.join(appDir, 'node_modules'), { recursive: true })
  fs.symlinkSync(
    '.pnpm/drizzle-orm@0.45.4/node_modules/drizzle-orm',
    path.join(appDir, 'node_modules/drizzle-orm'),
  )
}

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true })
})

describe('prepareStandalone', () => {
  it('copies static assets, public, drizzle and CLI runtime dependencies into the standalone tree', () => {
    const appDir = makeRoot()
    makeBuild(appDir)

    expect(prepareStandalone(appDir)).toMatchObject({ ok: true })

    const standalone = standaloneDir(appDir)
    expect(fs.readFileSync(path.join(standalone, '.next/static/chunks/app.js'), 'utf8')).toBe('chunk')
    expect(fs.readFileSync(path.join(standalone, 'public/logo.svg'), 'utf8')).toBe('<svg/>')
    expect(fs.readFileSync(path.join(standalone, 'drizzle/sqlite/0000_init.sql'), 'utf8')).toContain('CREATE TABLE')
    expect(fs.existsSync(path.join(standalone, '.next/cache'))).toBe(true)

    const better = path.join(standalone, 'node_modules/better-sqlite3')
    expect(fs.lstatSync(better).isSymbolicLink()).toBe(true)
    expect(fs.readlinkSync(better)).toBe(
      '.pnpm/better-sqlite3@13.0.3/node_modules/better-sqlite3',
    )
    const drizzle = path.join(standalone, 'node_modules/drizzle-orm')
    expect(fs.lstatSync(drizzle).isSymbolicLink()).toBe(false)
    expect(fs.readFileSync(path.join(drizzle, 'index.cjs'), 'utf8')).toBe('module.exports = {}\n')
  })

  it('is idempotent and fails without a standalone server', () => {
    const appDir = makeRoot()
    makeBuild(appDir)
    expect(prepareStandalone(appDir)).toMatchObject({ ok: true })
    expect(prepareStandalone(appDir)).toMatchObject({ ok: true })

    const missing = makeRoot()
    const result = prepareStandalone(missing)
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/standalone server/)
  })

  it('creates the cache directory with explicit ownership when requested', () => {
    const appDir = makeRoot()
    makeBuild(appDir)
    const result = ensureStandaloneCache(appDir, { uid: process.getuid?.() ?? 0, gid: process.getgid?.() ?? 0 })
    expect(result).toEqual({ ok: true })
    expect(fs.existsSync(path.join(standaloneDir(appDir), '.next/cache'))).toBe(true)
  })

  it('reports the cache ownership it applied and stops before swapping node_modules on failure', () => {
    const appDir = makeRoot()
    makeBuild(appDir)
    const uid = process.getuid?.() ?? 0
    const gid = process.getgid?.() ?? 0
    const prepared = prepareStandalone(appDir, { uid, gid })
    expect(prepared).toEqual({ ok: true, cacheOwner: { uid, gid } })

    const broken = makeRoot()
    makeBuild(broken)
    fs.rmSync(path.join(broken, '.next/standalone/.next'), { recursive: true, force: true })
    fs.writeFileSync(path.join(broken, '.next/standalone/.next'), 'not a directory')
    const failed = prepareStandalone(broken)
    expect(failed.ok).toBe(false)
    expect(fs.lstatSync(path.join(broken, 'node_modules')).isSymbolicLink()).toBe(false)
  })
})

describe('linkRuntimeNodeModules', () => {
  it('replaces the full root node_modules with a symlink to the standalone runtime deps', () => {
    const appDir = makeRoot()
    makeBuild(appDir)
    write(path.join(appDir, 'node_modules/dev-only/index.js'), 'x')
    expect(prepareStandalone(appDir)).toMatchObject({ ok: true })

    expect(linkRuntimeNodeModules(appDir)).toEqual({ ok: true })

    const link = path.join(appDir, 'node_modules')
    expect(fs.lstatSync(link).isSymbolicLink()).toBe(true)
    expect(fs.readlinkSync(link)).toBe('.next/standalone/node_modules')
    expect(fs.existsSync(path.join(appDir, 'node_modules/dev-only'))).toBe(false)
    expect(linkRuntimeNodeModules(appDir)).toEqual({ ok: true })
  })

  it('fails when the standalone runtime is absent', () => {
    const appDir = makeRoot()
    const result = linkRuntimeNodeModules(appDir)
    expect(result.ok).toBe(false)
  })
})

describe('cleanPackageCaches', () => {
  it('removes npm/pnpm/apt caches under the configured root', () => {
    const root = makeRoot()
    write(path.join(root, 'root/.npm/_cacache/data'), 'x')
    write(path.join(root, 'root/.local/share/pnpm/store/data'), 'x')
    write(path.join(root, 'root/.cache/node-gyp/out'), 'x')
    write(path.join(root, 'home/kiosk/.npm/data'), 'x')
    write(path.join(root, 'home/kiosk/.cache/data'), 'x')
    write(path.join(root, 'var/lib/apt/lists/example'), 'x')
    write(path.join(root, 'var/cache/apt/archives/example.deb'), 'x')
    const keep = path.join(root, 'var/lib/apt/keep')
    write(keep, 'x')

    const removed = cleanPackageCaches({ root })

    expect(removed.length).toBeGreaterThan(0)
    expect(fs.existsSync(path.join(root, 'root/.npm'))).toBe(false)
    expect(fs.existsSync(path.join(root, 'root/.local/share/pnpm'))).toBe(false)
    expect(fs.existsSync(path.join(root, 'home/kiosk/.npm'))).toBe(false)
    expect(fs.readdirSync(path.join(root, 'var/lib/apt/lists'))).toEqual([])
    expect(fs.readdirSync(path.join(root, 'var/cache/apt/archives'))).toEqual([])
    expect(fs.existsSync(keep)).toBe(true)
  })
})
