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
