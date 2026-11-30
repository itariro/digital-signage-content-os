import fs from 'node:fs'
import path from 'node:path'
import type { StorageRootName } from './types'

export const GIB = 1024 ** 3
export const DEFAULT_FREE_TARGET_BYTES = 2 * GIB
export const EIGHT_GB_CLASS_MIN_BYTES = 7 * GIB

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

function isSafeTrashRoot(candidate: string): boolean {
  const resolved = path.resolve(candidate)
  if (!fs.existsSync(resolved)) return true
  let st
  try {
    st = fs.lstatSync(resolved)
  } catch {
    return false
  }
  if (!st.isDirectory() || st.isSymbolicLink()) return false
  let real
  try {
    real = fs.realpathSync(resolved)
  } catch {
    return false
  }
  const parent = path.dirname(resolved)
  // Reject the entry itself when it is a symlink, even if an ancestor path is
  // symlinked (as /var is on macOS). Compare against the real parent location.
  let parentReal = parent
  if (fs.existsSync(parent)) {
    try {
      parentReal = fs.realpathSync(parent)
    } catch {
      return false
    }
  }
  if (real !== path.join(parentReal, path.basename(resolved))) return false
  if (fs.existsSync(parent)) {
    try {
      const pst = fs.lstatSync(parent)
      if (pst.isSymbolicLink()) return false
    } catch {
      return false
    }
  }
  return true
}

export function trashRoots(): string[] {
  const candidates = [trashRoot(), path.join(dataDir(), '.mural-trash')]
  const roots: string[] = []
  const seen = new Set<string>()
  for (const candidate of candidates) {
    const resolved = path.resolve(candidate)
    if (seen.has(resolved)) continue
    if (!isSafeTrashRoot(resolved)) continue
    seen.add(resolved)
    roots.push(candidate)
  }
  return roots
}

function isWithin(target: string, root: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(target))
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
}

export function trashForCandidate(target: string, root: StorageRootName): string {
  const existing = trashRoots().find((trash) => isWithin(target, trash))
  if (existing) return existing
  if (root === 'data') return path.join(dataDir(), '.mural-trash')
  return trashRoot()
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
  if (totalBytes >= EIGHT_GB_CLASS_MIN_BYTES) return DEFAULT_FREE_TARGET_BYTES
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
  const lexical = path.resolve(target)
  const candidates = [lexical]
  if (fs.existsSync(lexical)) {
    try {
      candidates.push(fs.realpathSync(lexical))
    } catch {}
  }
  return neverDeletePaths().some((keep) => {
    const root = path.resolve(keep)
    const roots = [root]
    if (fs.existsSync(root)) {
      try {
        roots.push(fs.realpathSync(root))
      } catch {}
    }
    return candidates.some((candidate) =>
      roots.some((candidateRoot) => candidate === candidateRoot || candidate.startsWith(candidateRoot + path.sep)),
    )
  })
}
