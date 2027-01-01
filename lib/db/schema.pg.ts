import { pgTable, text, bigserial, timestamp, doublePrecision, index, uniqueIndex, integer, jsonb, boolean } from 'drizzle-orm/pg-core'

export const frameDocuments = pgTable('frame_documents', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull().unique(),
  name: text('name').notNull(),
  data: jsonb('data').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  resolutionWidth: integer('resolution_width').notNull().default(1920),
  resolutionHeight: integer('resolution_height').notNull().default(1080),
  screenWidthMm: integer('screen_width_mm'),
  screenHeightMm: integer('screen_height_mm'),
  revision: integer('revision').notNull().default(1),
  contentHash: text('content_hash'),
  updatedBy: text('updated_by'),
})

export const frameTemplates = pgTable('frame_templates', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  data: jsonb('data').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  revision: integer('revision').notNull().default(1),
  contentHash: text('content_hash'),
  updatedBy: text('updated_by'),
})

export const contentSources = pgTable('content_sources', {
  id: text('id').primaryKey(),
  frameId: text('frame_id').notNull(),
  kind: text('kind').notNull(),
  name: text('name').notNull(),
  config: jsonb('config').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
})

export type FrameDocument = typeof frameDocuments.$inferSelect
export type NewFrameDocument = typeof frameDocuments.$inferInsert
export type ContentSource = typeof contentSources.$inferSelect
export type NewContentSource = typeof contentSources.$inferInsert
export type FrameTemplate = typeof frameTemplates.$inferSelect
export type NewFrameTemplate = typeof frameTemplates.$inferInsert

export const displayHistory = pgTable('display_history', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  frameId: text('frame_id').notNull(),
  decisionId: text('decision_id').notNull(),
  ruleId: text('rule_id'),
  layoutId: text('layout_id').notNull(),
  shownAt: timestamp('shown_at', { withTimezone: true }).notNull(),
  score: doublePrecision('score').notNull(),
}, (table) => ({
  uniqueConstraint: uniqueIndex('display_history_unique').on(table.frameId, table.decisionId, table.shownAt),
  frameTimeIndex: index('display_history_frame_time').on(table.frameId, table.shownAt),
}))

export type DisplayHistory = typeof displayHistory.$inferSelect
export type NewDisplayHistory = typeof displayHistory.$inferInsert

export const canvasState = pgTable('canvas_state', {
  instanceId: text('instance_id').primaryKey(),
  revision: integer('revision').notNull().default(0),
  data: jsonb('data').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  reportedRevision: integer('reported_revision'),
  clockOffsetMs: doublePrecision('clock_offset_ms'),
  clockUncertaintyMs: doublePrecision('clock_uncertainty_ms'),
  viewportW: integer('viewport_w'),
  viewportH: integer('viewport_h'),
  fpsAvg: doublePrecision('fps_avg'),
  reportedAt: timestamp('reported_at', { withTimezone: true }),
})

export const databaseSchema = {
  frameDocuments,
  frameTemplates,
  contentSources,
  displayHistory,
  canvasState,
}

export const assets = pgTable('assets', {
  id: text('id').primaryKey(),
  type: text('type').notNull(),
  name: text('name').notNull(),
  mime: text('mime').notNull(),
  size: integer('size').notNull(),
  hash: text('hash').notNull().unique(),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  refCount: integer('ref_count').notNull().default(0),
  source: text('source').notNull().default('local'),
})

export const syncQueue = pgTable('sync_queue', {
  id: text('id').primaryKey(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  operation: text('operation').notNull(),
  payload: jsonb('payload').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  attempts: integer('attempts').notNull().default(0),
  nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull(),
  status: text('status').notNull().default('pending'),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  baseRevision: integer('base_revision'),
})

export const syncCheckpoints = pgTable('sync_checkpoints', {
  id: text('id').primaryKey(),
  scope: text('scope').notNull(),
  cursor: text('cursor').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
})


export const syncConflicts = pgTable('sync_conflicts', {
  id: text('id').primaryKey(),
  instanceId: text('instance_id').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  localRevision: integer('local_revision').notNull(),
  remoteRevision: integer('remote_revision').notNull(),
  localPayload: jsonb('local_payload'),
  remotePayload: jsonb('remote_payload'),
  status: text('status').notNull().default('open'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
})

export const idempotencyKeys = pgTable('idempotency_keys', {
  key: text('key').primaryKey(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
})

export const instances = pgTable('instances', {
  id: text('id').primaryKey(),
  deviceTokenHash: text('device_token_hash'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
})

export const enrollmentCodes = pgTable('enrollment_codes', {
  codeHash: text('code_hash').primaryKey(),
  instanceId: text('instance_id').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  consumedAt: timestamp('consumed_at', { withTimezone: true }),
})

export const auditLog = pgTable('audit_log', {
  id: text('id').primaryKey(),
  actor: text('actor').notNull(),
  action: text('action').notNull(),
  targetType: text('target_type').notNull(),
  targetId: text('target_id').notNull(),
  details: jsonb('details'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
})

export const canvasAssets = pgTable('canvas_assets', {
  hash: text('hash').primaryKey(),
  mime: text('mime').notNull(),
  size: integer('size').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
})

export const instanceTelemetry = pgTable('instance_telemetry', {
  instanceId: text('instance_id').primaryKey(),
  reportedAt: timestamp('reported_at', { withTimezone: true }).notNull(),
  uptimeSeconds: integer('uptime_seconds').notNull().default(0),
  appUptimeSeconds: integer('app_uptime_seconds').notNull().default(0),
  appStatus: text('app_status').notNull().default('unknown'),
  systemStatus: text('system_status').notNull().default('unknown'),
  cpuUsagePct: doublePrecision('cpu_usage_pct'),
  loadAvg1m: doublePrecision('load_avg_1m'),
  loadAvg5m: doublePrecision('load_avg_5m'),
  loadAvg15m: doublePrecision('load_avg_15m'),
  cpuCores: integer('cpu_cores'),
  memoryTotalBytes: doublePrecision('memory_total_bytes'),
  memoryUsedBytes: doublePrecision('memory_used_bytes'),
  memoryRssBytes: doublePrecision('memory_rss_bytes'),
  storageTotalBytes: doublePrecision('storage_total_bytes'),
  storageUsedBytes: doublePrecision('storage_used_bytes'),
  storageFreeBytes: doublePrecision('storage_free_bytes'),
  appVersion: text('app_version'),
  installerVersion: text('installer_version'),
  nodeVersion: text('node_version'),
  nextVersion: text('next_version'),
  osName: text('os_name'),
  osArch: text('os_arch'),
  hostname: text('hostname'),
  syncStatus: text('sync_status'),
  lastSyncAt: timestamp('last_sync_at', { withTimezone: true }),
  syncError: text('sync_error'),
  syncQueueDepth: integer('sync_queue_depth'),
  syncConflictCount: integer('sync_conflict_count'),
  updateAvailable: boolean('update_available').default(false),
  latestVersion: text('latest_version'),
  updateChannel: text('update_channel'),
  details: jsonb('details'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
})

export const displayPresence = pgTable('display_presence', {
  frameId: text('frame_id').primaryKey(),
  firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull(),
  userAgent: text('user_agent'),
})

export const instanceCommands = pgTable('instance_commands', {
  id: text('id').primaryKey(),
  instanceId: text('instance_id').notNull(),
  action: text('action').notNull(),
  payload: jsonb('payload'),
  status: text('status').notNull().default('pending'),
  createdBy: text('created_by').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  dispatchedAt: timestamp('dispatched_at', { withTimezone: true }),
  deliveredAt: timestamp('delivered_at', { withTimezone: true }),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  result: jsonb('result'),
  error: text('error'),
}, (t) => ({
  instanceCreatedIdx: index('instance_commands_instance_created_idx').on(t.instanceId, t.createdAt),
}))
