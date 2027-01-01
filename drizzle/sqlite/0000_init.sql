CREATE TABLE IF NOT EXISTS frame_documents (
  id TEXT PRIMARY KEY,
  identifier TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  content_hash TEXT,
  updated_by TEXT,
  resolution_width INTEGER NOT NULL DEFAULT 1920,
  resolution_height INTEGER NOT NULL DEFAULT 1080,
  screen_width_mm INTEGER,
  screen_height_mm INTEGER
);
CREATE TABLE IF NOT EXISTS frame_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS content_sources (
  id TEXT PRIMARY KEY,
  frame_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  config TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS display_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  frame_id TEXT NOT NULL,
  decision_id TEXT NOT NULL,
  rule_id TEXT,
  layout_id TEXT NOT NULL,
  shown_at INTEGER NOT NULL,
  score REAL NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS display_history_unique ON display_history(frame_id, decision_id, shown_at);
CREATE TABLE IF NOT EXISTS sync_queue (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  idempotency_key TEXT NOT NULL UNIQUE,
  base_revision INTEGER
);
CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  hash TEXT NOT NULL UNIQUE,
  version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  ref_count INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'local'
);
CREATE TABLE IF NOT EXISTS sync_checkpoints (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  cursor TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_conflicts (
  id TEXT PRIMARY KEY,
  instance_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  local_revision INTEGER NOT NULL,
  remote_revision INTEGER NOT NULL,
  local_payload TEXT,
  remote_payload TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS idempotency_keys (
  key TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS instances (
  id TEXT PRIMARY KEY,
  device_token_hash TEXT,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER
);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  details TEXT,
  created_at INTEGER NOT NULL
);

-- additive columns (runner ignores duplicate-column on re-run)
ALTER TABLE sync_queue ADD COLUMN base_revision INTEGER;
CREATE TABLE IF NOT EXISTS enrollment_codes (
  code_hash TEXT PRIMARY KEY,
  instance_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER
);

CREATE TABLE IF NOT EXISTS canvas_state (
  instance_id TEXT PRIMARY KEY,
  revision INTEGER NOT NULL DEFAULT 0,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  reported_revision INTEGER,
  clock_offset_ms REAL,
  clock_uncertainty_ms REAL,
  viewport_w INTEGER,
  viewport_h INTEGER,
  fps_avg REAL,
  reported_at INTEGER
);

CREATE TABLE IF NOT EXISTS canvas_assets (
  hash TEXT PRIMARY KEY,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS instance_telemetry (
  instance_id TEXT PRIMARY KEY,
  reported_at INTEGER NOT NULL,
  uptime_seconds INTEGER NOT NULL DEFAULT 0,
  app_uptime_seconds INTEGER NOT NULL DEFAULT 0,
  app_status TEXT NOT NULL DEFAULT 'unknown',
  system_status TEXT NOT NULL DEFAULT 'unknown',
  cpu_usage_pct REAL,
  load_avg_1m REAL,
  load_avg_5m REAL,
  load_avg_15m REAL,
  cpu_cores INTEGER,
  memory_total_bytes REAL,
  memory_used_bytes REAL,
  memory_rss_bytes REAL,
  storage_total_bytes REAL,
  storage_used_bytes REAL,
  storage_free_bytes REAL,
  app_version TEXT,
  installer_version TEXT,
  node_version TEXT,
  next_version TEXT,
  os_name TEXT,
  os_arch TEXT,
  hostname TEXT,
  sync_status TEXT,
  last_sync_at INTEGER,
  sync_error TEXT,
  sync_queue_depth INTEGER,
  sync_conflict_count INTEGER,
  update_available INTEGER DEFAULT 0,
  latest_version TEXT,
  update_channel TEXT,
  details TEXT,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS instance_commands (
  id TEXT PRIMARY KEY,
  instance_id TEXT NOT NULL,
  action TEXT NOT NULL,
  payload TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  dispatched_at INTEGER,
  delivered_at INTEGER,
  completed_at INTEGER,
  result TEXT,
  error TEXT
);

-- Existing frame databases predate delivery acknowledgements. The migration
-- runner tolerates the duplicate-column error on fresh installs.
ALTER TABLE instance_commands ADD COLUMN delivered_at INTEGER;

CREATE INDEX IF NOT EXISTS instance_commands_instance_created_idx ON instance_commands (instance_id, created_at);

CREATE TABLE IF NOT EXISTS display_presence (
  frame_id TEXT PRIMARY KEY,
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  user_agent TEXT
);

INSERT OR IGNORE INTO sync_checkpoints (id, scope, cursor, updated_at)
SELECT 'frame-kind:' || identifier, 'frame-kind', 'virtual', updated_at
FROM frame_documents
WHERE identifier != 'canvas-library'
  AND identifier NOT IN (SELECT id FROM instances)
  AND NOT EXISTS (
    SELECT 1 FROM audit_log
    WHERE action = 'revoke_instance' AND target_id = frame_documents.identifier
  );
