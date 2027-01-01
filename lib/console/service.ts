import { and, eq } from 'drizzle-orm'
import { getDb, type Database } from '@/lib/db'
import { getDatabaseMode } from '@/lib/db/mode'
import * as sqliteSchema from '@/lib/db/schema.sqlite'
import { getSqliteDb } from '@/lib/db/sqlite'
import { getTables } from '@/lib/db/tables'
import { getFrameKind, setFrameKind, type FrameKind, type FrameKindExecutor } from '@/lib/frame-identity'
import { clearDisplaySession } from '@/lib/display-auth'

export interface FrameSummary {
  identifier: string
  name: string
  updatedAt: Date | string | null
  revision: number | null
  screenWidthMm?: number | null
  screenHeightMm?: number | null
}

export interface InstanceCard {
  id: string
  createdAt: Date | string | null
  lastSeenAt: Date | string | null
  frame: FrameSummary | null
}

/**
 * Instances joined with their registered frame document (identifier ===
 * instance id). Console page and GET /api/instances shared this query and
 * the frameMap enrichment duplicated across both (Duplicated Code smell).
 */
export async function listInstanceCards(): Promise<InstanceCard[]> {
  const db = getDb()
  const tables = getTables()
  const instances = await db.select().from(tables.instances)
  const frames = await db.select().from(tables.frameDocuments)
  const frameMap = new Map(frames.map((f) => [f.identifier, f]))
  return instances.map((i) => {
    const f = frameMap.get(i.id)
    return {
      id: i.id,
      createdAt: i.createdAt ?? null,
      lastSeenAt: i.lastSeenAt ?? null,
      frame: f ? {
        identifier: f.identifier,
        name: f.name,
        updatedAt: f.updatedAt,
        revision: f.revision,
        screenWidthMm: f.screenWidthMm ?? null,
        screenHeightMm: f.screenHeightMm ?? null,
      } : null,
    }
  })
}

/**
 * Register a device. Enrollment moved to lib/console/enroll: the admin API
 * returns only a one-time code now, and the plaintext token exists solely in
 * the /api/enroll response (spec §3).
 */
export async function registerInstance(name?: string): Promise<{ instanceId: string; enrollmentCode: string; expiresAt: Date }> {
  const { issueEnrollmentCode } = await import('@/lib/console/enroll')
  const issued = await issueEnrollmentCode()
  if (name) {
    const db = getDb()
    const tables = getTables()
    await db.update(tables.frameDocuments)
      .set({ name })
      .where(eq(tables.frameDocuments.identifier, issued.instanceId))
  }
  return { instanceId: issued.instanceId, enrollmentCode: issued.code, expiresAt: issued.expiresAt }
}

export async function revokeInstance(id: string): Promise<void> {
  if (getDatabaseMode() === 'sqlite') {
    const st = sqliteSchema
    const sdb = getSqliteDb()
    sdb.transaction((tx) => {
      const txDb = tx as unknown as FrameKindExecutor
      const instance = tx
        .select({ id: st.instances.id })
        .from(st.instances)
        .where(eq(st.instances.id, id))
        .limit(1)
        .get()
      const kind = getFrameKind(id, txDb) as FrameKind | null
      const hasRevokedKind = kind === 'revoked'
      const hasAudit = !instance && !hasRevokedKind
        ? Boolean(
            tx
              .select({ id: st.auditLog.id })
              .from(st.auditLog)
              .where(and(eq(st.auditLog.action, 'revoke_instance'), eq(st.auditLog.targetId, id)))
              .limit(1)
              .get(),
          )
        : false
      if (!instance && !hasRevokedKind && !hasAudit) return
      if (instance) tx.delete(st.instances).where(eq(st.instances.id, id)).run()
      // Keep the retained document from later qualifying as a virtual frame.
      setFrameKind(id, 'revoked', txDb)
      clearDisplaySession(id, txDb)
    })
    return
  }

  const db = getDb()
  const tables = getTables()
  await db.transaction(async (tx) => {
    const txDb = tx as unknown as Database
    const [instance] = await tx
      .select({ id: tables.instances.id })
      .from(tables.instances)
      .where(eq(tables.instances.id, id))
      .limit(1)
    const kind = await getFrameKind(id, txDb)
    const hasRevokedKind = kind === 'revoked'
    const hasAudit = !instance && !hasRevokedKind
      ? (
          await tx
            .select({ id: tables.auditLog.id })
            .from(tables.auditLog)
            .where(and(eq(tables.auditLog.action, 'revoke_instance'), eq(tables.auditLog.targetId, id)))
            .limit(1)
        ).length > 0
      : false
    if (!instance && !hasRevokedKind && !hasAudit) return
    if (instance) await tx.delete(tables.instances).where(eq(tables.instances.id, id))
    // Keep the retained document from later qualifying as a virtual frame.
    await setFrameKind(id, 'revoked', txDb)
    await clearDisplaySession(id, txDb)
  })
}
