import type { CanvasDeployment, CanvasIdentify, CanvasState } from '@/lib/types'
import { canvasDeploymentSchema, canvasIdentifySchema } from './schema'

function parseDeployment(value: unknown): CanvasDeployment | null {
  if (value === null || value === undefined) return null
  const result = canvasDeploymentSchema.safeParse(value)
  return result.success ? (result.data as CanvasDeployment) : null
}

function parseIdentify(value: unknown): CanvasIdentify | null {
  if (value === null || value === undefined) return null
  const result = canvasIdentifySchema.safeParse(value)
  return result.success ? (result.data as CanvasIdentify) : null
}

/**
 * Drop malformed stored canvas state and malformed deployments or identify
 * requests so corrupt data is treated as no canvas activity instead of
 * crashing the output summary, render model or deadline scheduling.
 */
export function sanitizeCanvasState(value: unknown): CanvasState | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  if (record.v !== 1) return null
  return {
    v: 1,
    active: parseDeployment(record.active),
    pending: parseDeployment(record.pending),
    identify: parseIdentify(record.identify),
  }
}
