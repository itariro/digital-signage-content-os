import fs from 'node:fs'
import path from 'node:path'
import { readAppVersion, RUNTIME_INCOMPLETE_MARKER } from '../kiosk/updater'
import {
  BLEACHBIT_ALLOWLIST,
  RETENTION,
  appDir,
  assetsDir,
  backupRoot,
  canvasAssetsDir,
  dbBackupsDir,
  mediaDir,
  runtimeBackupRoot,
  stagingRoot,
  stateFile,
  targetFreeBytes,
  trashRoots,
  uploadsDir,
} from './policy'
import { ageDays, dirStats, filesystemStats, listDirs, listFiles, pathStats } from './fs-utils'
import { countExpiredCanvasState, countOldHistory, readStorageDbRefs } from './db-refs'
import { preview, resolveAllowlist, listCleaners, type ExecFileFn } from './os-cleanup'
import type { GcCandidate, GcFailure, GcPlan, StorageRootName } from './types'

export interface PlanOptions {
  nowMs?: number
  exec?: ExecFileFn
}

function makeCandidate(
  input: Omit<GcCandidate, 'ageDays'> & { mtimeMs?: number; nowMs?: number },
): GcCandidate {
  const { nowMs = Date.now(), ...candidate } = input
  return {
    ...candidate,
    ageDays: candidate.mtimeMs ? ageDays(candidate.mtimeMs, nowMs) : 0,
  }
}

function updateCandidates(nowMs: number): GcCandidate[] {
  const candidates: GcCandidate[] = []
  const current = readAppVersion(appDir())
  for (const dir of listDirs(stagingRoot())) {
    if (path.basename(dir) === current) continue
    const stats = dirStats(dir)
    candidates.push(makeCandidate({
      path: dir,
      root: 'updates',
      bytes: stats.bytes,
      tier: 1,
      reason: 'staging is not the current version',
      provider: 'native',
      mtimeMs: stats.mtimeMs,
      nowMs,
    }))
  }
  for (const file of listFiles(stagingRoot())) {
    if (!file.endsWith('.tar.gz')) continue
    const stats = pathStats(file)
    candidates.push(makeCandidate({
      path: file,
      root: 'updates',
      bytes: stats.bytes,
      tier: 1,
      reason: 'staging archive',
      provider: 'native',
      mtimeMs: stats.mtimeMs,
      nowMs,
    }))
  }
  return candidates
}

function runtimeBackupCandidates(nowMs: number): GcCandidate[] {
  const completed = listDirs(runtimeBackupRoot())
    .filter((dir) => !fs.existsSync(path.join(dir, RUNTIME_INCOMPLETE_MARKER)))
    .map((dir) => ({ dir, stats: dirStats(dir) }))
    .sort((a, b) => b.stats.mtimeMs - a.stats.mtimeMs)
  const newest = completed[0]?.dir
  const cutoff = nowMs - RETENTION.runtimeSnapshotDays * 86_400_000
  return completed
    .filter(({ dir, stats }) => dir !== newest && stats.mtimeMs < cutoff)
    .map(({ dir, stats }) => makeCandidate({
      path: dir,
      root: 'updates',
      bytes: stats.bytes,
      tier: 1,
      reason: 'completed runtime snapshot beyond retention',
      provider: 'native',
      mtimeMs: stats.mtimeMs,
      nowMs,
    }))
}

function appBackupCandidates(nowMs: number): GcCandidate[] {
  const backups = listDirs(backupRoot())
    .map((dir) => ({ dir, stats: dirStats(dir) }))
    .sort((a, b) => b.stats.mtimeMs - a.stats.mtimeMs)
  let keep = backups[0]?.dir
  try {
    const state = JSON.parse(fs.readFileSync(stateFile(), 'utf8'))
    if (state?.lastBackup && backups.some((backup) => backup.dir === state.lastBackup)) keep = state.lastBackup
  } catch {}
  return backups
    .filter(({ dir }) => dir !== keep)
    .map(({ dir, stats }) => makeCandidate({
      path: dir,
      root: 'updates',
      bytes: stats.bytes,
      tier: 1,
      reason: 'app backup beyond last-known-good',
      provider: 'native',
      mtimeMs: stats.mtimeMs,
      nowMs,
    }))
}

function dbBackupCandidates(nowMs: number): GcCandidate[] {
  const siblings = (base: string) => [base, `${base}-wal`, `${base}-shm`].filter((candidate) => fs.existsSync(candidate))
  const bases = listFiles(dbBackupsDir())
    .filter((file) => /^frame-.*\.db$/.test(path.basename(file)))
    .sort((a, b) => pathStats(b).mtimeMs - pathStats(a).mtimeMs)
  const keep = new Set<string>()
  for (const base of bases.slice(0, RETENTION.dbBackups)) {
    for (const file of siblings(base)) keep.add(file)
  }
  const candidates: GcCandidate[] = []
  for (const file of listFiles(dbBackupsDir())) {
    if (keep.has(file)) continue
    const stats = pathStats(file)
    candidates.push(makeCandidate({
      path: file,
      root: 'data',
      bytes: stats.bytes,
      tier: 1,
      reason: 'database backup beyond retention',
      provider: 'native',
      mtimeMs: stats.mtimeMs,
      nowMs,
    }))
  }
  return candidates
}

function dbRowCandidates(nowMs: number): GcCandidate[] {
  const candidates: GcCandidate[] = []
  const historyCutoff = nowMs - RETENTION.historyDays * 86_400_000
  if (countOldHistory(historyCutoff) > 0) {
    candidates.push({
      path: 'sqlite://display_history/expired',
      root: 'data',
      bytes: 0,
      tier: 1,
      reason: 'display history beyond 7 days',
      ageDays: RETENTION.historyDays,
      provider: 'native',
    })
  }
  if (countExpiredCanvasState(nowMs) > 0) {
    candidates.push({
      path: 'sqlite://canvas_state/expired',
      root: 'data',
      bytes: 0,
      tier: 1,
      reason: 'expired canvas state with nothing pending',
      ageDays: RETENTION.historyDays,
      provider: 'native',
    })
  }
  return candidates
}

function trashCandidates(nowMs: number): GcCandidate[] {
  return trashRoots().flatMap((root) => listDirs(root).map((dir) => {
    const stats = dirStats(dir)
    return makeCandidate({
      path: dir,
      root: 'trash' as const,
      bytes: stats.bytes,
      tier: 1 as const,
      reason: 'pending trash from an earlier GC run',
      provider: 'native' as const,
      mtimeMs: stats.mtimeMs,
      nowMs,
    })
  }))
}

async function bleachbitCandidates(ids: string[], exec?: ExecFileFn): Promise<{ candidates: GcCandidate[]; failures: GcFailure[] }> {
  const candidates: GcCandidate[] = []
  const failures: GcFailure[] = []
  for (const id of ids) {
    try {
      const result = await preview(id, exec)
      if (result.bytes <= 0) continue
      candidates.push({
        path: id,
        root: 'bleachbit',
        bytes: result.bytes,
        tier: 1,
        reason: 'allowlisted OS cleanup',
        ageDays: 0,
        provider: 'bleachbit',
        cleanerId: id,
      })
    } catch (error) {
      failures.push({
        path: id,
        reason: error instanceof Error ? error.message : String(error),
      })
    }
  }
  return { candidates, failures }
}

function orphanFileCandidates(dir: string, root: StorageRootName, reason: string, isReferenced: (name: string) => boolean, nowMs: number): GcCandidate[] {
  const cutoff = nowMs - RETENTION.orphanDays * 86_400_000
  const candidates: GcCandidate[] = []
  for (const file of listFiles(dir)) {
    const stats = pathStats(file)
    if (stats.mtimeMs >= cutoff || isReferenced(path.basename(file))) continue
    candidates.push(makeCandidate({
      path: file,
      root,
      bytes: stats.bytes,
      tier: 2,
      reason,
      provider: 'native',
      mtimeMs: stats.mtimeMs,
      nowMs,
    }))
  }
  return candidates
}

function tier2Candidates(nowMs: number): GcCandidate[] {
  const refs = readStorageDbRefs()
  if (!refs) return []
  const candidates: GcCandidate[] = []
  candidates.push(...orphanFileCandidates(uploadsDir(), 'data', 'upload has no database reference', (name) => refs.uploadNames.has(name), nowMs))
  candidates.push(...orphanFileCandidates(mediaDir(), 'data', 'media has no frame reference', (name) => refs.mediaNames.has(name), nowMs))
  candidates.push(
    ...orphanFileCandidates(
      canvasAssetsDir(),
      'data',
      'canvas asset has no active or pending state',
      (name) => refs.canvasHashes.has(name.replace(/\.[^.]+$/, '')),
      nowMs,
    ),
  )
  candidates.push(...orphanFileCandidates(assetsDir(), 'data', 'asset file has no registry row', (name) => refs.assetNames.has(name), nowMs))
  return candidates
}

// The planner returns the full deterministic, ordered candidate set. Task 8's
// apply step consumes candidates in this order and stops once
// targetBytes - freeBytes has been reclaimed; later candidates stay unexecuted.
// The planner itself does not stop early and does not apply anything.
export async function buildGcPlan(opts: PlanOptions = {}): Promise<GcPlan> {
  const nowMs = opts.nowMs ?? Date.now()
  const allowlist = resolveAllowlist(await listCleaners(opts.exec))
  const missingCleaners = (BLEACHBIT_ALLOWLIST as readonly string[]).filter((id) => !allowlist.includes(id))
  const bleachbit = await bleachbitCandidates(allowlist, opts.exec)
  const candidates = [
    ...updateCandidates(nowMs),
    ...runtimeBackupCandidates(nowMs),
    ...appBackupCandidates(nowMs),
    ...dbBackupCandidates(nowMs),
    ...dbRowCandidates(nowMs),
    ...trashCandidates(nowMs),
    ...bleachbit.candidates,
    ...tier2Candidates(nowMs),
  ].sort((a, b) => a.tier - b.tier || b.ageDays - a.ageDays || a.path.localeCompare(b.path))

  const fsStats = filesystemStats(stagingRoot())
  return {
    generatedAt: new Date(nowMs).toISOString(),
    candidates,
    // BleachBit preview bytes are estimates, so this total is an estimate too.
    // Apply and report must not present it as exact reclaimed space.
    projectedBytes: candidates.reduce((sum, candidate) => sum + candidate.bytes, 0),
    projectedBytesAreEstimate: candidates.some((candidate) => candidate.provider === 'bleachbit'),
    missingCleaners,
    failures: bleachbit.failures,
    targetBytes: targetFreeBytes(fsStats.totalBytes),
    freeBytes: fsStats.freeBytes,
  }
}
