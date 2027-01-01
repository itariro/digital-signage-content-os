import type { FrameOutputSummary, LocalFrameEnrollmentSummary } from '@/lib/frame-output'
import type { FrameSchedule } from '@/lib/types'

export type FrameType = 'physical' | 'virtual' | 'pending' | 'local'
export type FrameAttentionReason = 'missing-document' | 'revoked'

export type FrameWall = {
  id: string
  name: string
  state: 'draft' | 'scheduled' | 'live'
  row: number
  col: number
}

export type Frame = {
  id: string
  name: string
  type?: FrameType
  needsAttention?: FrameAttentionReason
  layoutId: string | null
  layoutName: string | null
  layouts: { id: string; name: string }[]
  albums?: { id: string; name: string; theme?: string }[]
  schedule?: FrameSchedule
  timezone?: string
  hostTimezone?: string | null
  wall?: FrameWall | null
  resolutionWidth: number
  resolutionHeight: number
  screenWidthMm: number | null
  screenHeightMm: number | null
  updatedAt?: string | Date
  hosted?: boolean
  displayKey?: string
  output?: FrameOutputSummary
  enrollment?: LocalFrameEnrollmentSummary
}

export type FrameDirectoryCounts = {
  physical: number
  virtual: number
  pending: number
  local: number
  needsAttention: number
}

export type FrameDirectoryFilter = 'all' | 'physical' | 'virtual' | 'walls'

export function frameType(frame: Pick<Frame, 'id' | 'type'>): FrameType {
  if (frame.type) return frame.type
  return frame.id === 'home' ? 'local' : 'virtual'
}

export function summarizeFrameDirectory(frames: Frame[]): FrameDirectoryCounts {
  return frames.reduce(
    (counts, frame) => {
      counts[frameType(frame)] += 1
      if (frame.needsAttention) counts.needsAttention += 1
      return counts
    },
    { physical: 0, virtual: 0, pending: 0, local: 0, needsAttention: 0 },
  )
}

export function filterFrameDirectory(
  frames: Frame[],
  filter: FrameDirectoryFilter,
  query: string,
): { frames: Frame[]; attentionFrames: Frame[] } {
  const search = query.trim().toLowerCase()
  const matchesFilter = (frame: Frame) => {
    const type = frameType(frame)
    if (filter === 'physical') return type === 'physical'
    if (filter === 'virtual') return type === 'virtual'
    if (filter === 'walls') return Boolean(frame.wall)
    return true
  }
  const matchesQuery = (frame: Frame) =>
    !search || [frame.name, frame.id, frameType(frame), frame.layoutName, frame.wall?.name, frame.needsAttention]
      .some((value) => value?.toLowerCase().includes(search))
  const matches = frames.filter((frame) => matchesFilter(frame) && matchesQuery(frame))
  return {
    frames: matches.filter((frame) => !frame.needsAttention),
    attentionFrames: matches.filter((frame) => Boolean(frame.needsAttention)),
  }
}

export function classifyFrameDirectoryState({
  isLocal,
  hasDocument,
  hasEnrollment,
  checkedIn,
  frameKind,
}: {
  isLocal: boolean
  hasDocument: boolean
  hasEnrollment: boolean
  checkedIn: boolean
  frameKind: 'virtual' | 'revoked' | null
}): { type: FrameType; needsAttention?: FrameAttentionReason } {
  if (isLocal) return { type: 'local' }
  if (!hasDocument) {
    return {
      type: hasEnrollment && checkedIn ? 'physical' : 'pending',
      needsAttention: 'missing-document',
    }
  }
  if (frameKind === 'revoked') return { type: 'virtual', needsAttention: 'revoked' }
  if (!hasEnrollment) return { type: 'virtual' }
  return { type: checkedIn ? 'physical' : 'pending' }
}

export async function fetchFrames(url: string): Promise<Frame[]> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Could not load frames (HTTP ${response.status})`)
  const result: unknown = await response.json()
  if (!Array.isArray(result)) throw new Error('Unexpected frames response')
  return result as Frame[]
}

export type FrameRecordInput = {
  id: string
  name: string
  resolutionWidth: string | number
  resolutionHeight: string | number
  screenWidthMm?: string | number | null
  screenHeightMm?: string | number | null
}

export type FrameRecordResult =
  | { ok: true; id: string }
  | { ok: false; error: string }

async function frameRequestError(response: Response): Promise<string> {
  const result: unknown = await response.json().catch(() => null)
  if (result && typeof result === 'object' && 'error' in result && typeof result.error === 'string') {
    return result.error
  }
  return `Request failed (HTTP ${response.status})`
}

export async function saveFrameRecord(
  input: FrameRecordInput,
  method: 'POST' | 'PATCH' = 'POST',
): Promise<FrameRecordResult> {
  try {
    const response = await fetch('/api/frames', {
      method,
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    })
    if (!response.ok) return { ok: false, error: await frameRequestError(response) }
    return { ok: true, id: input.id }
  } catch {
    return { ok: false, error: 'Could not reach the frame service. Check your connection and try again.' }
  }
}

export async function deleteFrameRecord(id: string): Promise<FrameRecordResult> {
  try {
    const response = await fetch(`/api/frames?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
    if (!response.ok) return { ok: false, error: await frameRequestError(response) }
    return { ok: true, id }
  } catch {
    return { ok: false, error: 'Could not reach the frame service. Check your connection and try again.' }
  }
}
