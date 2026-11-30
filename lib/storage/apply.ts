import fs from 'node:fs'
import path from 'node:path'
import { acquireUpdateLock, lockFile } from '../kiosk/updater'
import {
  deleteExpiredCanvasState,
  deleteOldHistory,
  readStorageDbRefs,
  type StorageDbRefs,
} from './db-refs'
import { dirStats, filesystemStats, pathStats } from './fs-utils'
import { clean, type ExecFileFn } from './os-cleanup'
import {
  RETENTION,
  assetsDir,
  canvasAssetsDir,
  dataDir,
  isNeverDeletePath,
  mediaDir,
  stagingRoot,
  targetFreeBytes,
  trashForCandidate,
  trashRoots,
  uploadsDir,
} from './policy'
import { getDatabaseMode } from '../db/mode'
import { getSqliteRaw } from '../db/sqlite'
import { buildGcPlan } from './plan'
import type { GcCandidate, GcResult } from './types'

export interface ApplyOptions {
  plan?: Awaited<ReturnType<typeof buildGcPlan>>
  exec?: ExecFileFn
  nowMs?: number
}

function trashName(candidate: GcCandidate, index: number): string {
  return `${String(index).padStart(4, '0')}-${candidate.path.replace(/^[/\\]+/, '').replace(/[:/\\]+/g, '_')}`
}

function isWithin(target: string, root: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(target))
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
}

function inTrash(target: string): boolean {
  return trashRoots().some((root) => isWithin(target, root))
}

function isSqliteRow(candidate: GcCandidate): boolean {
  return candidate.path.startsWith('sqlite://')
}

function isLiveReference(candidate: GcCandidate, refs: StorageDbRefs): boolean {
  const name = path.basename(candidate.path)
  if (isWithin(candidate.path, uploadsDir())) return refs.uploadNames.has(name)
  if (isWithin(candidate.path, mediaDir())) return refs.mediaNames.has(name)
  if (isWithin(candidate.path, assetsDir())) return refs.assetNames.has(name)
  if (isWithin(candidate.path, canvasAssetsDir())) {
    return refs.canvasHashes.has(name.replace(/\.[^.]+$/, ''))
  }
  return false
}

function isSafeTrashRoot(root: string): boolean {
  return trashRoots().some((safe) => path.resolve(safe) === path.resolve(root))
}

function candidateFsTarget(candidate: GcCandidate): string {
  try {
    if (fs.existsSync(candidate.path) && fs.lstatSync(candidate.path).isDirectory()) {
      return candidate.path
    }
  } catch {
    // Fall through to parent.
  }
  return path.dirname(candidate.path)
}

export async function applyGc(opts: ApplyOptions = {}): Promise<GcResult> {
  const nowMs = opts.nowMs ?? Date.now()
  const lock = await acquireUpdateLock(lockFile())
  if (!lock) throw new Error('storage gc could not acquire update lock')

  try {
    const plan = opts.plan ?? (await buildGcPlan({ nowMs, exec: opts.exec }))
    const initial = filesystemStats(stagingRoot())
    const freeBefore = initial.freeBytes
    const targetBytes = targetFreeBytes(initial.totalBytes)
    // Stop as soon as measured free space reaches the target. Preview bytes are
    // not a promise about what a deletion will actually free.
    let stagingFreeBytes = freeBefore
    let dataFreeBytes = filesystemStats(dataDir()).freeBytes
    const dataTargetBytes = targetFreeBytes(filesystemStats(dataDir()).totalBytes)

    const result: GcResult = {
      removedBytes: 0,
      removed: [],
      skipped: [],
      failures: [...(plan.failures ?? [])],
      bleachbitCleaners: [],
      freeBytesBefore: freeBefore,
      freeBytesAfter: freeBefore,
      exitCode: 0,
    }

    const native = plan.candidates.filter((candidate) => candidate.provider === 'native')
    const batches = new Map<string, string>()

    const bleachbitIds: string[] = []
    for (const candidate of plan.candidates) {
      if (candidate.provider !== 'bleachbit' || !candidate.cleanerId) continue
      if (!bleachbitIds.includes(candidate.cleanerId)) bleachbitIds.push(candidate.cleanerId)
    }
    let bleachbitDone = false

    // Planner order is the contract: tier 1 native work and allowlisted OS
    // cleanup run before tier 2 content, and apply stops at the first point
    // where measured free space meets the target.
    for (const [index, candidate] of plan.candidates.entries()) {
      // Free-space stop decision uses the filesystem that owns the candidate.
      let candidateFreeBytes: number
      let candidateTargetBytes: number
      if (candidate.provider === 'bleachbit') {
        candidateFreeBytes = stagingFreeBytes
        candidateTargetBytes = targetBytes
      } else if (isSqliteRow(candidate)) {
        candidateFreeBytes = dataFreeBytes
        candidateTargetBytes = dataTargetBytes
      } else {
        const st = filesystemStats(candidateFsTarget(candidate))
        candidateFreeBytes = st.freeBytes
        candidateTargetBytes = targetFreeBytes(st.totalBytes)
      }
      if (candidateFreeBytes >= candidateTargetBytes) {
        result.skipped.push({ path: candidate.path, reason: 'free-space target reached' })
        continue
      }

      if (candidate.provider === 'bleachbit') {
        if (bleachbitDone) {
          result.skipped.push({ path: candidate.path, reason: 'already cleaned' })
          continue
        }
        bleachbitDone = true
        if (!bleachbitIds.length) continue
        result.bleachbitCleaners = [...bleachbitIds]
        try {
          await clean(bleachbitIds, opts.exec)
          stagingFreeBytes = filesystemStats(stagingRoot()).freeBytes
        } catch (error) {
          result.failures.push({
            path: bleachbitIds.join(','),
            reason: error instanceof Error ? error.message : String(error),
          })
        }
        continue
      }

      if (!inTrash(candidate.path) && isNeverDeletePath(candidate.path)) {
        result.skipped.push({ path: candidate.path, reason: 'never-delete policy' })
        continue
      }

      if (isSqliteRow(candidate)) {
        try {
          const deleted = candidate.path.startsWith('sqlite://display_history/')
            ? deleteOldHistory(nowMs - RETENTION.historyDays * 86_400_000)
            : deleteExpiredCanvasState(nowMs)
          if (!deleted) throw new Error('no expired rows remained')
          result.removed.push(candidate)
        } catch (error) {
          result.failures.push({
            path: candidate.path,
            reason: error instanceof Error ? error.message : String(error),
          })
        }
        continue
      }

      // Tier-2 file deletion is coordinated with database writers by holding the
      // SQLite write lock across the reference check and the rename. This
      // prevents a content save from committing a new reference in between.
      let dbTransactionOpen = false
      let dbHandle: ReturnType<typeof getSqliteRaw> | null = null
      try {
        if (candidate.tier === 2 && getDatabaseMode() === 'sqlite') {
          dbHandle = getSqliteRaw()
          dbHandle.exec('BEGIN IMMEDIATE')
          dbTransactionOpen = true
        }
        if (candidate.tier === 2) {
          const refs = readStorageDbRefs()
          if (!refs) {
            if (dbTransactionOpen && dbHandle) dbHandle.exec('ROLLBACK')
            dbTransactionOpen = false
            result.skipped.push({ path: candidate.path, reason: 'database refs unavailable' })
            continue
          }
          if (isLiveReference(candidate, refs)) {
            if (dbTransactionOpen && dbHandle) dbHandle.exec('ROLLBACK')
            dbTransactionOpen = false
            result.skipped.push({ path: candidate.path, reason: 'live database reference' })
            continue
          }
        }
        const isDir = fs.existsSync(candidate.path) && fs.lstatSync(candidate.path).isDirectory()
        const stats = isDir ? dirStats(candidate.path) : pathStats(candidate.path)
        if (!stats.files && !fs.existsSync(candidate.path)) throw new Error('candidate disappeared')
        if (candidate.mtimeMs && Math.abs(stats.mtimeMs - candidate.mtimeMs) > 1000) throw new Error('candidate changed since planning')
        if (candidate.bytes && stats.bytes !== candidate.bytes) throw new Error('candidate size changed since planning')

        const root = trashForCandidate(candidate.path, candidate.root)
        if (!isSafeTrashRoot(root)) {
          result.failures.push({ path: candidate.path, reason: 'unsafe trash root' })
          continue
        }

        const beforeFsPath = isDir ? candidate.path : path.dirname(candidate.path)
        const beforeFree = filesystemStats(beforeFsPath).freeBytes

        // Pending trash candidates already in a trash root are removed directly.
        if (inTrash(candidate.path)) {
          fs.rmSync(candidate.path, { recursive: true, force: true })
          const afterFree = filesystemStats(path.dirname(candidate.path)).freeBytes
          result.removedBytes += Math.max(0, afterFree - beforeFree)
          stagingFreeBytes = filesystemStats(stagingRoot()).freeBytes
          dataFreeBytes = filesystemStats(dataDir()).freeBytes
          result.removed.push(candidate)
          continue
        }

        // Lazily create the per-root batch directory and plan.json.
        if (!batches.has(root)) {
          const batchDir = path.join(root, `${nowMs}-${process.pid}`)
          fs.mkdirSync(batchDir, { recursive: true })
          const rootCandidates = native.filter(
            (c) => path.resolve(trashForCandidate(c.path, c.root)) === path.resolve(root),
          )
          fs.writeFileSync(
            path.join(batchDir, 'plan.json'),
            JSON.stringify({ generatedAt: plan.generatedAt, candidates: rootCandidates }, null, 2),
            { mode: 0o600 },
          )
          batches.set(root, batchDir)
        }
        const batch = batches.get(root)
        if (!batch) throw new Error('no trash batch for candidate')
        const target = path.join(batch, trashName(candidate, index))
        fs.mkdirSync(path.dirname(target), { recursive: true })
        fs.renameSync(candidate.path, target)
        if (dbTransactionOpen && dbHandle) {
          dbHandle.exec('COMMIT')
          dbTransactionOpen = false
        }

        // Recheck live references after the move as well as before it. A
        // reference can appear between planning and deletion, so restore the
        // file if the check fails for any reason, including a database read
        // error.
        if (candidate.tier === 2) {
          let live = false
          try {
            const refs = readStorageDbRefs()
            live = refs === null || isLiveReference(candidate, refs)
          } catch {
            live = true
          }
          if (live) {
            try {
              fs.renameSync(target, candidate.path)
            } catch (error) {
              result.failures.push({
                path: candidate.path,
                reason: error instanceof Error ? error.message : String(error),
              })
              continue
            }
            result.skipped.push({ path: candidate.path, reason: 'live database reference' })
            continue
          }
        }

        fs.rmSync(target, { recursive: true, force: true })

        const afterFree = filesystemStats(path.dirname(candidate.path)).freeBytes
        result.removedBytes += Math.max(0, afterFree - beforeFree)
        stagingFreeBytes = filesystemStats(stagingRoot()).freeBytes
        dataFreeBytes = filesystemStats(dataDir()).freeBytes
        result.removed.push(candidate)
      } catch (error) {
        result.failures.push({
          path: candidate.path,
          reason: error instanceof Error ? error.message : String(error),
        })
      } finally {
        if (dbTransactionOpen && dbHandle) {
          try { dbHandle.exec('ROLLBACK') } catch {}
        }
      }
    }

    result.freeBytesAfter = filesystemStats(stagingRoot()).freeBytes
    result.exitCode = result.failures.length ? 3 : 0
    return result
  } finally {
    lock.release()
  }
}
