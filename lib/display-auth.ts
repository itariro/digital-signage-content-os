import crypto from 'node:crypto'
import { eq } from 'drizzle-orm'
import { getDb, type Database } from '@/lib/db'
import { getDatabaseMode } from '@/lib/db/mode'
import { getTables } from '@/lib/db/tables'
import { hashToken } from '@/lib/sync/auth'
import { requireHostedOperator } from '@/lib/http-auth'
import { remoteEntityId } from '@/lib/sync/ids'
import { getFrameKind } from '@/lib/frame-identity'

const SECRET_ID = 'display-token-secret'
const TOKEN_HEADER = 'x-display-token'
export const DISPLAY_SETUP_TTL_MS = 10 * 60 * 1000
export const DISPLAY_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60

function authRequired(): boolean {
  return getDatabaseMode() === 'postgres'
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

function signPayload(secret: string, context: string, payload: string): string {
  return crypto.createHmac('sha256', secret).update(`${context}|${payload}`).digest('base64url')
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  if (left.length !== right.length) return false
  return crypto.timingSafeEqual(left, right)
}

/** Per-frame signed display token for device/API headers. */
export async function displayTokenForFrame(frameId: string): Promise<string> {
  const secret = await getDisplaySecret()
  return `${frameId}.${sign(secret, frameId)}`
}

export function displayAuthRequired(): boolean {
  return authRequired()
}

export function displaySessionCookieName(frameId: string): string {
  return `mural_display_${frameId}`
}

type ParsedToken = { frameId: string; expMs: number; nonce: string; signature: string }

function parseToken(token: string): ParsedToken | null {
  const parts = token.split('.')
  if (parts.length !== 4) return null
  const [frameId, expText, nonce, signature] = parts
  const expMs = Number(expText)
  if (!frameId || !nonce || !signature || !Number.isFinite(expMs)) return null
  return { frameId, expMs, nonce, signature }
}

function makeToken(context: string, secret: string, frameId: string, expMs: number, nonce: string): string {
  const payload = `${frameId}.${expMs}.${nonce}`
  return `${payload}.${signPayload(secret, context, payload)}`
}

async function createSetupToken(frameId: string, nowMs = Date.now()): Promise<string> {
  const secret = await getDisplaySecret()
  return makeToken(
    'setup',
    secret,
    frameId,
    nowMs + DISPLAY_SETUP_TTL_MS,
    crypto.randomBytes(18).toString('base64url'),
  )
}

/** Short-lived, single-use setup link an operator can open on a TV or browser. */
export async function createDisplaySetupPath(frameId: string, nowMs = Date.now()): Promise<string> {
  const token = await createSetupToken(frameId, nowMs)
  return displaySetupPathForFrame(frameId, token)
}

export function displaySetupPathForFrame(frameId: string, token: string): string {
  return `/frame/${encodeURIComponent(frameId)}?setup=${encodeURIComponent(token)}`
}

export async function consumeDisplaySetupToken(
  frameId: string,
  token: string | null | undefined,
  nowMs = Date.now(),
): Promise<boolean> {
  if (!token) return false
  const parsed = parseToken(token.trim())
  if (!parsed || parsed.frameId !== frameId || parsed.expMs <= nowMs) return false
  const secret = await getDisplaySecret()
  const payload = `${parsed.frameId}.${parsed.expMs}.${parsed.nonce}`
  if (!safeEqual(parsed.signature, signPayload(secret, 'setup', payload))) return false
  if ((await getFrameKind(frameId)) === 'revoked') return false
  const table = getTables().syncCheckpoints
  const id = `display-setup-used:${parsed.nonce}`
  const [existing] = await getDb().select({ id: table.id }).from(table).where(eq(table.id, id)).limit(1)
  if (existing) return false
  const inserted = await getDb()
    .insert(table)
    .values({ id, scope: 'display-setup-used', cursor: frameId, updatedAt: new Date(nowMs) })
    .onConflictDoNothing()
    .returning({ id: table.id })
  return inserted.length > 0
}

/** Issue an independent scoped session so previewing a frame does not disconnect its display. */
export async function issueDisplaySession(
  frameId: string,
  nowMs = Date.now(),
): Promise<{ token: string; maxAgeSeconds: number }> {
  const secret = await getDisplaySecret()
  const nonce = crypto.randomBytes(18).toString('base64url')
  const token = makeToken(
    'session',
    secret,
    frameId,
    nowMs + DISPLAY_SESSION_TTL_SECONDS * 1000,
    nonce,
  )
  const table = getTables().syncCheckpoints
  const now = new Date(nowMs)
  await getDb()
    .insert(table)
    .values({
      id: `display-session:${frameId}:${nonce}`,
      scope: `display-session:${frameId}`,
      cursor: token,
      updatedAt: now,
    })
    .onConflictDoUpdate({ target: table.id, set: { cursor: token, updatedAt: now } })
  return { token, maxAgeSeconds: DISPLAY_SESSION_TTL_SECONDS }
}

export async function verifyDisplaySessionToken(
  frameId: string,
  token: string | null | undefined,
  nowMs = Date.now(),
): Promise<boolean> {
  if (!token) return false
  const parsed = parseToken(token)
  if (!parsed || parsed.frameId !== frameId || parsed.expMs <= nowMs) return false
  const secret = await getDisplaySecret()
  const payload = `${parsed.frameId}.${parsed.expMs}.${parsed.nonce}`
  if (!safeEqual(parsed.signature, signPayload(secret, 'session', payload))) return false
  const table = getTables().syncCheckpoints
  const [marker] = await getDb()
    .select({ scope: table.scope, cursor: table.cursor })
    .from(table)
    .where(eq(table.id, `display-session:${frameId}:${parsed.nonce}`))
    .limit(1)
  return Boolean(
    marker &&
      marker.scope === `display-session:${frameId}` &&
      marker.cursor === token,
  )
}

export function clearDisplaySession(frameId: string): Promise<void>
export function clearDisplaySession(
  frameId: string,
  db: Pick<Database, 'delete'>,
): void | Promise<void>
export function clearDisplaySession(
  frameId: string,
  db?: Pick<Database, 'delete'>,
): void | Promise<void> {
  const table = getTables().syncCheckpoints
  const query = (db ?? getDb()).delete(table).where(eq(table.scope, `display-session:${frameId}`))
  const runnable = query as { run?: () => unknown } & PromiseLike<unknown>
  if (typeof runnable.run === 'function') {
    runnable.run()
    return db ? undefined : Promise.resolve()
  }
  return Promise.resolve(runnable).then(() => undefined)
}

export function displaySetupFromQuery(
  query: { setup?: string | string[]; key?: string | string[]; token?: string | string[] } | null | undefined,
): string | undefined {
  const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)
  return first(query?.setup)
}

function headerToken(request: Request): string | null {
  const header = request.headers.get(TOKEN_HEADER)
  if (header?.trim()) return header.trim()
  const authorization = request.headers.get('authorization') ?? ''
  const match = authorization.match(/^Bearer\s+(.+)$/i)
  return match?.[1]?.trim() || null
}

function cookieValue(request: Request, name: string): string | null {
  const header = request.headers.get('cookie') ?? ''
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index < 0) continue
    if (part.slice(0, index).trim() !== name) continue
    const value = part.slice(index + 1).trim()
    try {
      return decodeURIComponent(value)
    } catch {
      return value
    }
  }
  return null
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

async function matchesSignedDisplayToken(frameId: string, token: string): Promise<boolean> {
  if (!token.startsWith(`${frameId}.`)) return false
  if (token.split('.').length !== 2) return false
  const secret = await getDisplaySecret()
  return safeEqual(token, `${frameId}.${sign(secret, frameId)}`)
}

/**
 * Kiosk/sqlite stays open for local screens (existing LAN deployments).
 * Hosted/postgres requires the frame's signed token or device credential in
 * a header, or a scoped HttpOnly display session cookie issued by a setup link.
 */
export async function verifyDisplayAccess(request: Request, frameId: string): Promise<boolean> {
  if (!authRequired()) return true
  const token = headerToken(request)
  if (token) {
    if (await matchesSignedDisplayToken(frameId, token)) return true
    if (await matchesDeviceCredential(frameId, token)) return true
  }
  const session = cookieValue(request, displaySessionCookieName(frameId))
  if (session && (await verifyDisplaySessionToken(frameId, session))) return true
  return false
}

export type DisplayOrOperatorAccess = { ok: boolean; display: boolean }

/**
 * Display requests carry a display credential or session cookie; operator
 * requests carry the console session. Only a display request counts as
 * presence for virtual-frame deployment eligibility.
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

/** The open-URL page accepts an operator session or a scoped display session cookie. */
export async function verifyDisplayPageAccess(
  frameId: string,
  sessionToken?: string | null,
): Promise<boolean> {
  if (!authRequired()) return true
  if (sessionToken && (await verifyDisplaySessionToken(frameId, sessionToken))) return true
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
