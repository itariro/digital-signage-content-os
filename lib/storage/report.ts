import fs from 'node:fs'
import path from 'node:path'
import {
  BLEACHBIT_ALLOWLIST,
  appDir,
  dataDir,
  stagingRoot,
  storageRoot,
  targetFreeBytes,
  trashRoot,
  trashRoots,
  updateRoot,
} from './policy'
import { dirStats, filesystemStats, listDirs, pathStats } from './fs-utils'
import { discoverCleaners, resolveAllowlist, type ExecFileFn } from './os-cleanup'
import { isRuntimeExcluded } from './runtime-manifest'
import type { RootUsage, StorageReport } from './types'

function runtimeUsage(root: string) {
  const result = { bytes: 0, files: 0, excludedBytes: 0 }
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      const relative = path.relative(root, full).replace(/\\/g, '/')
      if (isRuntimeExcluded(relative)) {
        result.excludedBytes += entry.isDirectory() ? dirStats(full).bytes : pathStats(full).bytes
        continue
      }
      if (entry.isDirectory()) {
        try {
          const st = fs.lstatSync(full)
          if (st.isDirectory() && !st.isSymbolicLink()) walk(full)
        } catch {}
      } else if (entry.isFile()) {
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
  const discovered = await discoverCleaners(opts.exec)
  const cleaners = resolveAllowlist(discovered.cleaners)
  const missingCleaners = BLEACHBIT_ALLOWLIST.filter((id) => !cleaners.includes(id))
  const fsStats = filesystemStats(stagingRoot())
  return {
    generatedAt: new Date().toISOString(),
    freeBytes: fsStats.freeBytes,
    totalBytes: fsStats.totalBytes,
    targetBytes: targetFreeBytes(fsStats.totalBytes),
    roots: usage,
    runtime: runtimeUsage(appDir()),
    bleachbit: { available: discovered.available, cleaners, missingCleaners },
    trash: trashRoots().flatMap((root) => listDirs(root)),
  }
}
