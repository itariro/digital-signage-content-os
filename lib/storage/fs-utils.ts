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
  const totalOverride = Number(process.env.MURAL_TEST_TOTAL_BYTES)
  const freeOverride = Number(process.env.MURAL_TEST_FREE_BYTES)
  if (
    process.env.MURAL_TEST_TOTAL_BYTES &&
    process.env.MURAL_TEST_FREE_BYTES &&
    Number.isFinite(totalOverride) &&
    Number.isFinite(freeOverride)
  ) {
    return { totalBytes: totalOverride, freeBytes: freeOverride }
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
    .filter((entry) => entry.isDirectory() && !entry.isSymbolicLink())
    .map((entry) => path.join(target, entry.name))
    .sort((a, b) => a.localeCompare(b))
}

export function listFiles(target: string): string[] {
  if (!fs.existsSync(target)) return []
  const found: string[] = []
  const walk = (current: string) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) {
        try {
          const st = fs.lstatSync(full)
          if (st.isDirectory() && !st.isSymbolicLink()) walk(full)
        } catch {}
      } else if (entry.isFile()) {
        found.push(full)
      }
    }
  }
  walk(target)
  return found.sort((a, b) => a.localeCompare(b))
}
