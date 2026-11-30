import { getDatabaseMode } from '../db/mode'
import { getSqliteRaw, getSqliteReadOnly } from '../db/sqlite'
import { parseCanvasAssetRef } from '../canvas/asset-refs'

export interface StorageDbRefs {
  uploadNames: Set<string>
  mediaNames: Set<string>
  assetNames: Set<string>
  assetIds: Set<string>
  canvasHashes: Set<string>
}

function walkStrings(value: unknown, visit: (text: string) => void): void {
  if (typeof value === 'string') {
    visit(value)
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) walkStrings(item, visit)
    return
  }
  if (value && typeof value === 'object') {
    for (const item of Object.values(value as Record<string, unknown>)) walkStrings(item, visit)
  }
}

function parseJson(text: unknown): unknown {
  try {
    return typeof text === 'string' ? JSON.parse(text) : text
  } catch {
    return null
  }
}

export function readStorageDbRefs(): StorageDbRefs | null {
  if (getDatabaseMode() !== 'sqlite') return null
  const raw = getSqliteReadOnly() as any
  // An unreadable database must not turn every stored file into an orphan.
  if (!raw) return null
  const refs: StorageDbRefs = {
    uploadNames: new Set<string>(),
    mediaNames: new Set<string>(),
    assetNames: new Set<string>(),
    assetIds: new Set<string>(),
    canvasHashes: new Set<string>(),
  }

  let malformed = false
  for (const row of raw.prepare('SELECT data FROM frame_documents').all() as Array<{ data: unknown }>) {
    let parsed: unknown
    if (typeof row.data === 'string') {
      try {
        parsed = JSON.parse(row.data)
      } catch {
        malformed = true
        break
      }
    } else {
      parsed = row.data
    }
    walkStrings(parsed, (text) => {
      const upload = text.match(/^\/api\/uploads\/([^/?#]+)$/)
      if (upload) refs.uploadNames.add(upload[1])
      const media = text.match(/^\/api\/media\/([^/?#]+)$/)
      if (media) refs.mediaNames.add(media[1])
      const canvas = parseCanvasAssetRef(text)
      if (canvas) refs.canvasHashes.add(canvas)
    })
  }

  if (malformed) return null

  if (!malformed) {
    for (const row of raw.prepare('SELECT data FROM canvas_state').all() as Array<{ data: unknown }>) {
      let parsed: unknown
      if (typeof row.data === 'string') {
        try {
          parsed = JSON.parse(row.data)
        } catch {
          malformed = true
          break
        }
      } else {
        parsed = row.data
      }
      walkStrings(parsed, (text) => {
        const upload = text.match(/^\/api\/uploads\/([^/?#]+)$/)
        if (upload) refs.uploadNames.add(upload[1])
        const media = text.match(/^\/api\/media\/([^/?#]+)$/)
        if (media) refs.mediaNames.add(media[1])
        const canvas = parseCanvasAssetRef(text)
        if (canvas) refs.canvasHashes.add(canvas)
      })
    }
  }

  if (malformed) return null

  for (const row of raw.prepare('SELECT id, name FROM assets').all() as Array<{ id: string; name: string }>) {
    refs.assetIds.add(row.id)
    refs.assetNames.add(row.name)
  }

  // canvas_assets is a local file registry, not a reference set. Only hashes
  // found in frame documents or canvas state protect a file from tier 2 GC.
  return refs
}

export function countOldHistory(cutoffMs: number): number {
  if (getDatabaseMode() !== 'sqlite') return 0
  const raw = getSqliteReadOnly() as any
  if (!raw) return 0
  const row = raw.prepare('SELECT count(*) AS n FROM display_history WHERE shown_at < ?').get(cutoffMs)
  return Number(row?.n ?? 0)
}

export function deleteOldHistory(cutoffMs: number): number {
  if (getDatabaseMode() !== 'sqlite') return 0
  const raw = getSqliteRaw() as any
  return Number(raw.prepare('DELETE FROM display_history WHERE shown_at < ?').run(cutoffMs).changes ?? 0)
}

function isExpiredCanvasState(data: unknown, nowMs: number): boolean {
  const state = parseJson(data) as any
  if (!state || typeof state !== 'object') return false
  if (state.pending) return false
  if (state.identify && typeof state.identify.until === 'number' && state.identify.until > nowMs) return false
  if (!state.active) return true
  if (state.active.releaseAt === null || state.active.releaseAt === undefined) return false
  return Number(state.active.releaseAt) <= nowMs
}

export function countExpiredCanvasState(nowMs: number): number {
  if (getDatabaseMode() !== 'sqlite') return 0
  const raw = getSqliteReadOnly() as any
  if (!raw) return 0
  const rows = raw.prepare('SELECT data FROM canvas_state').all() as Array<{ data: unknown }>
  return rows.filter((row) => isExpiredCanvasState(row.data, nowMs)).length
}

export function deleteExpiredCanvasState(nowMs: number): number {
  if (getDatabaseMode() !== 'sqlite') return 0
  const raw = getSqliteRaw() as any
  const rows = raw.prepare('SELECT instance_id, revision, data FROM canvas_state').all() as Array<{
    instance_id: string
    revision: number
    data: unknown
  }>
  let deleted = 0
  for (const row of rows) {
    if (!isExpiredCanvasState(row.data, nowMs)) continue
    const result = raw
      .prepare('DELETE FROM canvas_state WHERE instance_id = ? AND revision = ?')
      .run(row.instance_id, row.revision)
    deleted += Number(result.changes ?? 0)
  }
  return deleted
}
