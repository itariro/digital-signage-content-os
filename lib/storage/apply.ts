import fs from 'node:fs'
import path from 'node:path'
import { acquireUpdateLock, lockFile } from '../kiosk/updater'
import { deleteExpiredCanvasState, deleteOldHistory } from './db-refs'
import { dirStats, filesystemStats, listDirs, pathStats } from './fs-utils'
import { clean, type ExecFileFn } from './os-cleanup'
import {
  RETENTION,
  isNeverDeletePath,
  stagingRoot,
  targetFreeBytes,
  trashRoot,
} from './policy'
import { buildGcPlan } from './plan'
import type { GcCandidate, GcFailure, GcResult } from './types'

export interface ApplyOptions {
  plan?: Awaited<ReturnType<typeof buildGcPlan>>
  exec?: ExecFileFn
  nowMs?: number
}

function trashName(candidate: GcCandidate, index: number): string {
  return `${String(index).padStart(4, '0')}-${candidate.path.replace(/^[/\\]+/, '').replace(/[:/\\]+/g, '_')}`
}

function clearCompletedTrash(): void {
  const root = trashRoot()
  for (const dir of listDirs(root)) {
    const manifest = path.join(dir, 'plan.json')
    if (fs.existsSync(manifest)) fs.rmSync(dir, { recursive: true, force: true })
  }
}

export async function applyGc(opts: ApplyOptions = {}): Promise<GcResult> {
  const nowMs = opts.nowMs ?? Date.now()
  const lock = await acquireUpdateLock(lockFile())
  if (!lock) throw new Error('storage gc could not acquire update lock')

  try {
    const plan = opts.plan ?? (await buildGcPlan({ nowMs, exec: opts.exec }))
    const freeBefore = filesystemStats(stagingRoot()).freeBytes
    const targetBytes = targetFreeBytes(filesystemStats(stagingRoot()).totalBytes)
    // Spec §3: stop as soon as the target is reached; never delete beyond it.
    let removableNeeded = Math.max(0, targetBytes - freeBefore)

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
    const bleachbitIds = plan.candidates
      .filter((candidate) => candidate.provider === 'bleachbit' && candidate.cleanerId)
      .map((candidate) => candidate.cleanerId!)

    const batch = path.join(trashRoot(), `${nowMs}-${process.pid}`)
    fs.mkdirSync(batch, { recursive: true })
    fs.writeFileSync(
      path.join(batch, 'plan.json'),
      JSON.stringify({ generatedAt: plan.generatedAt, candidates: native }, null, 2),
      { mode: 0o600 },
    )

    const moved: string[] = []
    for (const [index, candidate] of native.entries()) {
      if (result.removedBytes >= removableNeeded) {
        result.skipped.push({ path: candidate.path, reason: 'free-space target reached' })
        continue
      }
      if (isNeverDeletePath(candidate.path)) {
        result.skipped.push({ path: candidate.path, reason: 'never-delete policy' })
        continue
      }

      try {
        if (candidate.path.startsWith('sqlite://display_history/')) {
          const deleted = deleteOldHistory(nowMs - RETENTION.historyDays * 86_400_000)
          if (!deleted) throw new Error('no expired history rows remained')
          result.removed.push(candidate)
          continue
        }
        if (candidate.path.startsWith('sqlite://canvas_state/')) {
          const deleted = deleteExpiredCanvasState(nowMs)
          if (!deleted) throw new Error('no expired canvas state rows remained')
          result.removed.push(candidate)
          continue
        }

        const stats = fs.existsSync(candidate.path) && fs.lstatSync(candidate.path).isDirectory()
          ? dirStats(candidate.path)
          : pathStats(candidate.path)
        if (!stats.files && !fs.existsSync(candidate.path)) throw new Error('candidate disappeared')
        if (candidate.mtimeMs && Math.abs(stats.mtimeMs - candidate.mtimeMs) > 1000) throw new Error('candidate changed since planning')
        if (candidate.bytes && stats.bytes !== candidate.bytes) throw new Error('candidate size changed since planning')

        const target = path.join(batch, trashName(candidate, index))
        fs.mkdirSync(path.dirname(target), { recursive: true })
        fs.renameSync(candidate.path, target)
        moved.push(target)
        result.removed.push(candidate)
        result.removedBytes += stats.bytes
      } catch (error) {
        result.failures.push({
          path: candidate.path,
          reason: error instanceof Error ? error.message : String(error),
        })
      }
    }

    for (const target of moved) {
      try {
        fs.rmSync(target, { recursive: true, force: true })
      } catch (error) {
        result.failures.push({
          path: target,
          reason: error instanceof Error ? error.message : String(error),
        })
      }
    }

    const freeAfterNative = filesystemStats(stagingRoot()).freeBytes
    if (freeAfterNative < targetBytes && bleachbitIds.length) {
      try {
        await clean(bleachbitIds, opts.exec)
        result.bleachbitCleaners = bleachbitIds
      } catch (error) {
        result.failures.push({
          path: bleachbitIds.join(','),
          reason: error instanceof Error ? error.message : String(error),
        })
      }
    }

    clearCompletedTrash()
    result.freeBytesAfter = filesystemStats(stagingRoot()).freeBytes
    result.exitCode = result.failures.length ? 3 : 0
    return result
  } finally {
    lock.release()
  }
}
