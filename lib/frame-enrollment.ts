import type { LocalFrameEnrollmentSummary } from '@/lib/frame-output'
import { getSyncState } from '@/lib/sync/client'

export function getLocalEnrollmentSummary(): LocalFrameEnrollmentSummary | null {
  const instanceId = process.env.INSTANCE_ID
  if (!instanceId) return null
  const endpoint = process.env.SYNC_ENDPOINT
  let endpointOrigin: string | null = null
  if (endpoint) {
    try {
      endpointOrigin = new URL(endpoint).origin
    } catch {
      endpointOrigin = null
    }
  }
  const syncState = getSyncState()
  return {
    instanceId,
    endpointOrigin,
    paired: Boolean(instanceId && endpoint && process.env.SYNC_TOKEN),
    syncEnabled: process.env.SYNC_ENABLED !== 'false',
    lastSyncAt: syncState.lastSyncAt,
    lastError: syncState.lastError,
    running: syncState.running,
  }
}
