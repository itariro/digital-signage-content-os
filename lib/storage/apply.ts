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
  isNeverDeletePath,
  mediaDir,
  stagingRoot,
  targetFreeBytes,
  trashForCandidate,
  trashRoots,
  uploadsDir,
} from './policy'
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
    let freeBytes = freeBefore

    const result: GcResult = {
      removedBytes: 0,
      removed: [],
      skipped: [],
      failures: [],
      bleachbitCleaners: [],
      freeBytesBefore: freeBefore,
      freeBytesAfter: freeBefore,
      exitCode: 0,
    }

    const native = plan.candidates.filter((candidate) => candidate.provider === 'native')
    const batches = new Map<string, string>()
    for (const candidate of native) {
      const root = trashForCandidate(candidate.path, candidate.root)
      const batch = path.join(root, `${nowMs}-${process.pid}`)
      if (!batches.has(root)) {
        batches.set(root, batch)
        fs.mkdirSync(batch, { recursive: true })
      }
    }
    for (const [root, batch] of batches) {
      const candidates = native.filter((candidate) => trashForCandidate(candidate.path, candidate.root) === root)
      fs.writeFileSync(
        path.join(batch, 'plan.json'),
        JSON.stringify({ generatedAt: plan.generatedAt, candidates }, null, 2),
        { mode: 0o600 },
      )
    }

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
      if (freeBytes >= targetBytes) {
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
          freeBytes = filesystemStats(stagingRoot()).freeBytes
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

      if (candidate.tier === 2) {
        const refs = readStorageDbRefs()
        if (!refs) {
          result.skipped.push({ path: candidate.path, reason: 'database refs unavailable' })
          continue
        }
        if (isLiveReference(candidate, refs)) {
          result.skipped.push({ path: candidate.path, reason: 'live database reference' })
          continue
        }
      }

      try {
        const stats = fs.existsSync(candidate.path) && fs.lstatSync(candidate.path).isDirectory()
          ? dirStats(candidate.path)
          : pathStats(candidate.path)
        if (!stats.files && !fs.existsSync(candidate.path)) throw new Error('candidate disappeared')
        if (candidate.mtimeMs && Math.abs(stats.mtimeMs - candidate.mtimeMs) > 1000) throw new Error('candidate changed since planning')
        if (candidate.bytes && stats.bytes !== candidate.bytes) throw new Error('candidate size changed since planning')

        const batch = batches.get(trashForCandidate(candidate.path, candidate.root))
        if (!batch) throw new Error('no trash batch for candidate')
        const target = path.join(batch, trashName(candidate, index))
        fs.mkdirSync(path.dirname(target), { recursive: true })
        fs.renameSync(candidate.path, target)
        fs.rmSync(target, { recursive: true, force: true })

        const after = filesystemStats(stagingRoot()).freeBytes
        result.removedBytes += Math.max(0, after - freeBytes)
        freeBytes = after
        result.removed.push(candidate)
      } catch (error) {
        result.failures.push({
          path: candidate.path,
          reason: error instanceof Error ? error.message : String(error),
        })
      }
    }

    result.freeBytesAfter = filesystemStats(stagingRoot()).freeBytes
    result.exitCode = result.failures.length ? 3 : 0
    return result
  } finally {
    lock.release()
  }
}
