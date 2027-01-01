import crypto from 'node:crypto'
import { eq } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { getDatabaseMode } from '@/lib/db/mode'
import { getTables } from '@/lib/db/tables'
import { hashToken } from '@/lib/sync/auth'
import { requireHostedOperator } from '@/lib/http-auth'
import { remoteEntityId } from '@/lib/sync/ids'

const SECRET_ID = 'display-token-secret'
const TOKEN_HEADER = 'x-display-token'

function authRequired(): boolean {
  return getDatabaseMode() === 'postgres'
}

function base64Url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url')
}

async function getDisplaySecret(): Promise<string> {
  const db = getDb()
  const { syncCheckpoints } = getTables()
  const [existing] = await db.select().from(syncCheckpoints).where(eq(syncCheckpoints.id, SECRET_ID)).limit(1)
  if (existing?.cursor) return existing.cursor
  const secret = crypto.randomBytes(32).toString('hex')
  const now = new Date()
  await db
    .insert(syncCheckpoints)
    .values({ id: SECRET_ID, scope: 'display-auth', cursor: secret, updatedAt: now })
    .onConflictDoNothing()
  const [row] = await db.select().from(syncCheckpoints).where(eq(syncCheckpoints.id, SECRET_ID)).limit(1)
  return row?.cursor ?? secret
}

function sign(secret: string, frameId: string): string {
  return crypto.createHmac('sha256', secret).update(frameId).digest('base64url')
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  if (left.length !== right.length) return false
  return crypto.timingSafeEqual(left, right)
}

/** Per-frame signed display token, embedded in the open-URL query string. */
export async function displayTokenForFrame(frameId: string): Promise<string> {
  const secret = await getDisplaySecret()
  return `${frameId}.${sign(secret, frameId)}`
}

export function displayAuthRequired(): boolean {
  return authRequired()
}

export function displayPathForFrame(frameId: string, token?: string | null): string {
  const base = `/frame/${encodeURIComponent(frameId)}`
  return token ? `${base}?key=${encodeURIComponent(token)}` : base
}

function tokenFromRequest(request: Request): string | null {
  try {
    const url = new URL(request.url)
    const key = url.searchParams.get('key') ?? url.searchParams.get('token')
    if (key?.trim()) return key.trim()
  } catch {
    // Request without a parseable URL: fall through to headers.
  }
  const header = request.headers.get(TOKEN_HEADER)
  if (header?.trim()) return header.trim()
  const authorization = request.headers.get('authorization') ?? ''
  const match = authorization.match(/^Bearer\s+(.+)$/i)
  return match?.[1]?.trim() || null
}

async function matchesDeviceCredential(frameId: string, token: string): Promise<boolean> {
  const tables = getTables()
  const hash = hashToken(token)
  const ids = Array.from(new Set([frameId, remoteEntityId(frameId)]))
  for (const id of ids) {
    const [row] = await getDb()
      .select({ id: tables.instances.id })
      .from(tables.instances)
      .where(eq(tables.instances.id, id))
      .limit(1)
    if (!row) continue
    const [credential] = await getDb()
      .select({ deviceTokenHash: tables.instances.deviceTokenHash })
      .from(tables.instances)
      .where(eq(tables.instances.id, id))
      .limit(1)
    if (credential?.deviceTokenHash && safeEqual(credential.deviceTokenHash, hash)) return true
  }
  return false
}

/**
 * Kiosk/sqlite stays open for local screens (existing LAN deployments).
 * Hosted/postgres requires either the frame's signed display token or the
 * frame's own device credential.
 */
export async function verifyDisplayAccess(request: Request, frameId: string): Promise<boolean> {
  if (!authRequired()) return true
  const token = tokenFromRequest(request)
  if (!token) return false
  if (token.startsWith(`${frameId}.`)) {
    const secret = await getDisplaySecret()
    return safeEqual(token, `${frameId}.${sign(secret, frameId)}`)
  }
  return matchesDeviceCredential(frameId, token)
}

export type DisplayOrOperatorAccess = { ok: boolean; display: boolean }

/**
 * Display requests carry the frame token/device credential; operator requests
 * carry the console session. Only a display request counts as presence for
 * virtual-frame deployment eligibility.
 */
export async function authorizeDisplayOrOperator(
  request: Request,
  frameId: string,
): Promise<DisplayOrOperatorAccess> {
  if (!authRequired()) return { ok: true, display: true }
  if (await verifyDisplayAccess(request, frameId)) return { ok: true, display: true }
  const operator = await requireHostedOperator(request)
  return { ok: Boolean(operator?.ok), display: false }
}

/** Operators signed in to the console keep access to frame content for editing. */
export async function verifyDisplayOrOperatorAccess(request: Request, frameId: string): Promise<boolean> {
  return (await authorizeDisplayOrOperator(request, frameId)).ok
}

export function displayUnauthorized(): Response {
  return Response.json({ error: 'Display authentication required' }, { status: 401 })
}

export async function verifyDisplayPageKey(frameId: string, key: string | null | undefined): Promise<boolean> {
  if (!authRequired()) return true
  if (!key) return false
  const token = key.trim()
  if (token.startsWith(`${frameId}.`)) {
    const secret = await getDisplaySecret()
    return safeEqual(token, `${frameId}.${sign(secret, frameId)}`)
  }
  return matchesDeviceCredential(frameId, token)
}

/** The open-URL page accepts the frame's display key or a signed-in operator. */
export async function verifyDisplayPageAccess(frameId: string, key: string | null | undefined): Promise<boolean> {
  if (!authRequired()) return true
  if (key && (await verifyDisplayPageKey(frameId, key))) return true
  try {
    const { auth } = await import('@clerk/nextjs/server')
    const { userId, has } = await auth()
    if (!userId) return false
    const role = process.env.CONSOLE_ADMIN_ROLE
    return !role || has({ role: role as import('@clerk/shared/types').OrganizationCustomRoleKey })
  } catch {
    return false
  }
}
