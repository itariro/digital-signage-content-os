import { OPERATOR_REQUEST_HEADER } from '@/lib/operator-request'
import type { FrameStore } from '@/lib/types'

export type FrameStoreResult =
  | { ok: true; store: FrameStore }
  | { ok: false; error: string }

export function frameStoreUrl(frameId?: string): string {
  return frameId ? `/api/store?frame=${encodeURIComponent(frameId)}` : '/api/store'
}

async function requestFrameStore(url: string): Promise<FrameStoreResult> {
  try {
    const response = await fetch(url, {
      credentials: 'include',
      cache: 'no-store',
      headers: { [OPERATOR_REQUEST_HEADER]: '1' },
    })
    if (!response.ok) return { ok: false, error: `Could not load frame content (HTTP ${response.status})` }
    return { ok: true, store: (await response.json()) as FrameStore }
  } catch {
    return { ok: false, error: 'Could not reach the frame service. Check your connection and try again.' }
  }
}

export function loadFrameStore(frameId?: string): Promise<FrameStoreResult> {
  return requestFrameStore(frameStoreUrl(frameId))
}

export async function fetchFrameStore(url: string): Promise<FrameStore> {
  const result = await requestFrameStore(url)
  if (!result.ok) throw new Error(result.error)
  return result.store
}
