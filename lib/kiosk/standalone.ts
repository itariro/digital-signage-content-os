import fs from 'node:fs'
import path from 'node:path'

export interface StandaloneResult {
  ok: boolean
  error?: string
  /** Ownership applied to the standalone cache, when the kiosk user exists. */
  cacheOwner?: { uid: number; gid: number } | null
}

/** Look up the kiosk service user once; every cache-ownership caller shares it. */
export function kioskUserIds(): { uid: number; gid: number } | null {
  try {
    const entry = fs.readFileSync('/etc/passwd', 'utf8').split('\n').find((line) => line.startsWith('kiosk:'))
    if (!entry) return null
    const [, , uid, gid] = entry.split(':')
    const parsed = { uid: Number(uid), gid: Number(gid) }
    if (!Number.isInteger(parsed.uid) || !Number.isInteger(parsed.gid)) return null
    return parsed
  } catch {
    return null
  }
}

export function standaloneDir(appDir: string): string {
  return path.join(appDir, '.next', 'standalone')
}

function copyTree(src: string, dest: string): void {
  fs.rmSync(dest, { recursive: true, force: true })
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.cpSync(src, dest, { recursive: true, dereference: true })
}

function ensureBetterSqliteLink(standalone: string): void {
  const nodeModules = path.join(standalone, 'node_modules')
  const link = path.join(nodeModules, 'better-sqlite3')
  let existing: fs.Stats | null = null
  try {
    existing = fs.lstatSync(link)
  } catch {
    existing = null
  }
  if (existing && !existing.isSymbolicLink()) return

  const pnpmDir = path.join(nodeModules, '.pnpm')
  let entries: string[] = []
  try {
    entries = fs.readdirSync(pnpmDir)
  } catch {
    entries = []
  }
  const match = entries.find((entry) => {
    if (!entry.startsWith('better-sqlite3@')) return false
    const pkg = path.join(pnpmDir, entry, 'node_modules', 'better-sqlite3', 'package.json')
    return fs.existsSync(pkg)
  })
  if (!match) {
    if (existing) return
    throw new Error('better-sqlite3 is missing from standalone node_modules')
  }
  const target = path.posix.join('.pnpm', match, 'node_modules', 'better-sqlite3')
  if (existing && fs.readlinkSync(link) === target) return
  if (existing) fs.rmSync(link, { force: true })
  fs.symlinkSync(target, link)
}

function ensureDrizzleOrm(appDir: string, standalone: string): void {
  const dest = path.join(standalone, 'node_modules', 'drizzle-orm')
  try {
    const stat = fs.lstatSync(dest)
    if (stat.isDirectory() && !stat.isSymbolicLink()) return
  } catch {
    // not present yet
  }
  const source = path.join(appDir, 'node_modules', 'drizzle-orm')
  if (!fs.existsSync(source)) {
    if (fs.existsSync(dest)) return
    throw new Error('drizzle-orm is missing from node_modules')
  }
  const real = fs.realpathSync(source)
  fs.rmSync(dest, { recursive: true, force: true })
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.cpSync(real, dest, { recursive: true, dereference: true })
}

export function prepareStandalone(
  appDir: string,
  opts: { uid?: number; gid?: number } = {},
): StandaloneResult {
  try {
    const standalone = standaloneDir(appDir)
    if (!fs.existsSync(path.join(standalone, 'server.js'))) {
      return { ok: false, error: `standalone server missing at ${path.join(standalone, 'server.js')}` }
    }
    const staticSource = path.join(appDir, '.next', 'static')
    if (fs.existsSync(staticSource)) {
      copyTree(staticSource, path.join(standalone, '.next', 'static'))
    }
    const publicSource = path.join(appDir, 'public')
    if (fs.existsSync(publicSource)) {
      copyTree(publicSource, path.join(standalone, 'public'))
    }
    const drizzleSource = path.join(appDir, 'drizzle')
    if (fs.existsSync(drizzleSource)) {
      copyTree(drizzleSource, path.join(standalone, 'drizzle'))
    }
    const initSql = path.join(standalone, 'drizzle', 'sqlite', '0000_init.sql')
    if (!fs.existsSync(initSql)) {
      return { ok: false, error: `standalone runtime is missing ${initSql}` }
    }
    // Best-effort: match install-kiosk.sh ownership for the kiosk service user.
    const cacheOwner = typeof opts.uid === 'number' && typeof opts.gid === 'number'
      ? { uid: opts.uid, gid: opts.gid }
      : kioskUserIds()
    const cache = ensureStandaloneCache(appDir, cacheOwner ?? {})
    if (!cache.ok) return cache
    fs.mkdirSync(path.join(standalone, 'node_modules'), { recursive: true })
    ensureBetterSqliteLink(standalone)
    ensureDrizzleOrm(appDir, standalone)
    return { ok: true, cacheOwner }
  } catch (e: unknown) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

export function ensureStandaloneCache(
  appDir: string,
  opts: { uid?: number; gid?: number } = {},
): StandaloneResult {
  try {
    const cache = path.join(standaloneDir(appDir), '.next', 'cache')
    fs.mkdirSync(cache, { recursive: true })
    if (typeof opts.uid === 'number' && typeof opts.gid === 'number') {
      try {
        fs.chownSync(cache, opts.uid, opts.gid)
      } catch {
        // best effort: the cache directory may already be writable by the service user
      }
    }
    return { ok: true }
  } catch (e: unknown) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

const RUNTIME_NODE_MODULES = '.next/standalone/node_modules'

export function linkRuntimeNodeModules(appDir: string): StandaloneResult {
  try {
    const standalone = standaloneDir(appDir)
    if (!fs.existsSync(path.join(standalone, 'node_modules'))) {
      return { ok: false, error: 'standalone node_modules is missing' }
    }
    const link = path.join(appDir, 'node_modules')
    let stat: fs.Stats | null = null
    try {
      stat = fs.lstatSync(link)
    } catch {
      stat = null
    }
    if (stat?.isSymbolicLink() && fs.readlinkSync(link) === RUNTIME_NODE_MODULES) {
      return { ok: true }
    }
    if (stat) fs.rmSync(link, { recursive: true, force: true })
    fs.symlinkSync(RUNTIME_NODE_MODULES, link)
    return { ok: true }
  } catch (e: unknown) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

function removeTree(target: string, root: string, removed: string[]): void {
  try {
    if (!fs.existsSync(target)) return
    fs.rmSync(target, { recursive: true, force: true })
    removed.push(path.relative(root, target).replace(/\\/g, '/'))
  } catch {
    // best effort; cleanup must never fail an install or update
  }
}

function emptyDir(target: string, root: string, removed: string[]): void {
  try {
    if (!fs.existsSync(target)) return
    let entries: string[] = []
    try {
      entries = fs.readdirSync(target)
    } catch {
      return
    }
    for (const entry of entries) {
      try {
        fs.rmSync(path.join(target, entry), { recursive: true, force: true })
        removed.push(path.relative(root, path.join(target, entry)).replace(/\\/g, '/'))
      } catch {
        // ignore entries we cannot remove
      }
    }
  } catch {
    // ignore missing/unreadable cache directories
  }
}

export function cleanPackageCaches(opts: { root?: string } = {}): string[] {
  const root = opts.root ?? process.env.KIOSK_RUNTIME_ROOT ?? '/'
  const removed: string[] = []
  for (const dir of [
    'root/.npm',
    'root/.local/share/pnpm',
    'root/.pnpm-store',
    'root/.cache',
    'home/kiosk/.npm',
    'home/kiosk/.local/share/pnpm',
    'home/kiosk/.cache',
  ]) {
    removeTree(path.join(root, dir), root, removed)
  }
  emptyDir(path.join(root, 'var/lib/apt/lists'), root, removed)
  emptyDir(path.join(root, 'var/cache/apt/archives'), root, removed)
  return removed
}
