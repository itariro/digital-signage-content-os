# Operations Guide

## Installation (instance)
1. Set `FRAME_MODE=instance`, `FRAME_DATA_DIR`, `FRAME_DB_PATH`.
2. Run the app (`pnpm build && pnpm start` or kiosk service). Migrations run on startup.
3. In the console, use "Add frame" (or `POST /api/instances`) to issue a one-time enrollment code. The code expires after 15 minutes and works once.
4. On the frame, run `sudo kiosk enroll <console-url> <CODE>`. It writes `/etc/dscos/frame.env` and restarts the app.
5. Lost the frame key? Call `POST /api/instances/<instanceId>/rotate` (or click "Reissue code" on the console card), then re-run `kiosk enroll` with the new code. Revoking an instance works the same as before (`DELETE /api/instances/<id>`).

## Frame enrollment and admin
- Enrollment requires an https console URL. Plain http is accepted only for loopback development (`localhost`, `127.0.0.1`, `::1`).
- Rotating a code invalidates every older code for that instance. Use the newest code.
- `sudo kiosk password <secret>` writes `FRAME_ADMIN_SECRET` and `FRAME_ADMIN_HASH` together in one atomic file update. It keeps a valid stored secret, otherwise uses a valid `FRAME_ADMIN_SECRET` from the environment, otherwise generates one. An invalid stored secret is replaced with a warning.
- Enrollment retires stale sync state: old queue rows, conflicts, and pull checkpoints from a previous pairing, then the new pairing syncs.
- A valid `FRAME_ADMIN_SECRET` is 32-128 base64url characters. If `FRAME_ADMIN_HASH` is set without a valid secret, the management surface stays read-only, login returns 401, and the display keeps running.
- Set `TRUST_PROXY=1` only behind a proxy that overwrites `x-forwarded-for`. Leave it unset on frames; unset means every client shares one rate-limit bucket.
- Invalid `KIOSK_MGMT_PORT` or `PORT` values are logged. No forwarder starts and the display is unaffected.
- Enrollment audit writes are best-effort: a failed insert logs the action and target but does not fail the request or lose a bundle.

## Console admin
- `/console` requires a signed-in Clerk account; set `CONSOLE_ADMIN_ROLE` to additionally require that Clerk role.
- Instance management APIs (`/api/instances` GET/POST, revoke, config push, delete, fleet, status, and actions) accept a Clerk session or the `x-admin-token: $CONSOLE_ADMIN_TOKEN` header. Frame-side sync APIs authenticate with the device bearer token.
- `CONSOLE_ADMIN_TOKEN` unset means fail-closed in production (HTTP 500 `misconfigured`); in non-production it opens with audit actor `dev-admin`.
- Asset upload/delete/list require a credential (Clerk session, admin token, or device bearer). Asset files are served without credentials (frames embed them) but content types are derived from bytes and sanitized: unsanctioned types download as `application/octet-stream`, SVG renders as `text/plain`, everything carries `X-Content-Type-Options: nosniff`. Limits: 10 MiB/file, `ASSET_MAX_COUNT`, `ASSET_MAX_TOTAL_BYTES`.

## Fleet, telemetry, and remote commands
- Frames POST telemetry to `/api/sync/telemetry` during each sync cycle. The console stores the latest report in `instance_telemetry`. Connection state uses the frame's `SYNC_INTERVAL_MINUTES`, default 15, and caps it at 60.
- Connection state derives from `lastSeenAt`: `online` within the report interval plus 2 minutes, `stale` within twice that, then `offline`. A frame with no report is `never_seen`.
- The frame administration console sidebar reads `/api/instances/fleet` with All, Online, and Offline filters. Selecting a frame reads `/api/instances/[id]/status`, which combines frame details, telemetry, canvas state, open conflict count, and the 25 most recent commands. Enrollment codes, conflict review, and the audit log stay in the sidebar tools menu. The dashboard keeps at most 24 telemetry samples per frame in memory and keys samples on `reportedAt` so command results do not duplicate readings.
- Queue a command with `POST /api/instances/[id]/actions` and cancel a pending one with `POST /api/instances/[id]/actions/[commandId]/cancel`. Listing the actions route returns the 30 most recent commands. Every queued action writes an audit entry.
- Frames claim pending commands in the telemetry response, mark delivery through `/api/sync/commands/delivery`, and post results to `/api/sync/commands/[commandId]/result`. Claims recover stale running commands before handing out new work.
- Actions: `sync_now`, `app_diagnostics` (set `payload.fix` to `true` to checkpoint the WAL, re-queue failed sync items, and clear a stale update lock), `app_restart`, `app_update_check`, `app_update_apply` (optional `payload.version`), `app_update_rollback`, `device_reboot`, `display_reload`, `db_checkpoint`, `clear_sync_errors`, and `fetch_logs` (`payload.lines` 10 to 300, default 80).
- `app_restart`, `app_update_apply`, `app_update_rollback`, `device_reboot`, and `fetch_logs` call `/usr/local/bin/dscos-remote-action` through `sudo -n`. That helper is the only sudo grant for the `kiosk` user and accepts only those fixed actions plus a bounded 10-300 line `dscos` journal read.
- `clear_sync_errors` re-queues only exhausted failures. Open conflict rows stay on the console and a repeated stale push reuses the existing open conflict.
- Commands ride the sync cycle, so dispatch latency follows `SYNC_INTERVAL_MINUTES`. `sync_now` runs a cycle after the frame receives it, but it cannot claim other commands early. A frame with sync disabled does not claim commands.
- Operators can discard all rejected conflicts from the Conflicts tab through the bulk discard API.

## Updating a frame
- Use `sudo kiosk update apply --yes` or the daily timer. The updater requires 2 GiB of free space (see Storage GC), verifies the staging tree has the standalone runtime, snapshots the installed runtime files and unit states, refreshes them, switches `/opt/dscos`, restarts `dscos`, and checks `/api/health`.
- The app service runs `/usr/bin/node .next/standalone/server.js`; frames need Node 24. The release archive ships a prebuilt CLI bundle and production dependencies, and `better-sqlite3` must match Node 24.
- After an update purges the legacy lightdm/Chromium display stack, the updater refuses rollback to a Chromium-era runtime. Reapply the latest release with `sudo kiosk update apply --yes`; Surf-era rollback remains available.
- Console commands `app_update_apply` and `app_update_rollback` run the same updater through the privileged helper.

## Service worker (kiosk displays)
- The worker (`/sw.js`, cache `frame-v2`) never caches `/api/*`; navigations
  are network-first with an offline shell fallback; static assets
  stale-while-revalidate.
- Displays stuck on an old cache recover automatically: on activate the
  worker deletes every non-current cache. To force recovery remotely, restart
  the kiosk app so `/sw.js` re-registers; for a hard reset run in the kiosk
  console: `navigator.serviceWorker.getRegistrations().then(rs =>
  rs.forEach(r => r.unregister()))`, then reload.

## Backup
- Instance snapshots run automatically at startup before any migration
  (rotation keeps `BACKUP_MAX`, default 10, in `$FRAME_DATA_DIR/backups`).
  A corrupt database is restored from the latest snapshot at boot; with no
  backup available startup fails loudly instead of serving a broken db.
- Periodic cron: `0 * * * * cd /app && FRAME_DATA_DIR=/var/lib/frame pnpm dlx tsx scripts/snapshot.ts`
- Instance: copy `FRAME_DB_PATH` (+ `-wal`/`-shm`) and `FRAME_DATA_DIR/assets` while app stopped, or use snapshot helper.
- Console: standard Postgres backup (pg_dump).

## Restore
- Stop app, replace DB file with backup, restart. Integrity check runs on startup.

## Upgrade
- Console: deploy from merged `main` with the runbook in `docs/vercel-console-deployment.md`, including a production database snapshot before migrations.
- Source checkout: pull new code, `pnpm install --frozen-lockfile`, `pnpm build`, restart. Migrations apply automatically. Frames need Node 24.
- Installed frame: `sudo kiosk update apply --yes` or the daily timer. The updater swaps the app and runtime files together and rolls back on a failed health check.

## Rollback
- Restore previous build + DB backup. Keep last-known-good.
- On a frame, `sudo kiosk update rollback` restores the app and the runtime snapshot saved by the last successful apply. The updater refuses a Chromium-era rollback after it removes the legacy display stack.

## Troubleshooting
- `SQLite integrity check failed`: restore from backup.
- Sync 410: instance too far behind; reset checkpoint (automatic full resync).
- Conflicts: inspect `/api/sync` status; resolve via console.

## Migration from hosted Postgres to instance
- Run `pnpm dlx tsx scripts/migrate-pg-to-sqlite.ts` with `DATABASE_URL` and `FRAME_DB_PATH`.

## Postgres schema (console)
- Apply migrations with `pnpm exec drizzle-kit migrate` (drizzle/0000..0008, latest: `0008_command_delivery`). Recent migrations add `canvas_state`, `canvas_assets`, `instance_telemetry`, `instance_commands`, and the `delivered_at` column on commands. Do not rely on `drizzle-kit push`: until 0002 the migration set was missing 8 console tables and the frame_documents sync columns (revision/content_hash/updated_by).
- Instance databases use SQLite and apply `drizzle/sqlite/0000_init.sql` automatically at startup. The init schema includes the telemetry and command tables.

## Multi-frame canvas

- The console Canvas rail manages canvas layouts, canvas albums and frame status. Console canvas routes require `resolveActor` and refuse requests when `INSTANCE_ID` is set. `GET /api/canvas/status?layoutId=<id>` returns the status rows used by the Status tab.
- Enroll every canvas member as an instance. A frame can join one scheduled or live canvas at a time. Keep network time enabled on every frame. The operator guide in `docs/canvas.md` covers deploy, release and calibration.
- Fast canvas polling uses `CANVAS_POLL_ACTIVE_SECONDS` (default `5`) while a frame has a pending, scheduled, or live canvas deployment or identify request, and `CANVAS_POLL_IDLE_SECONDS` (default `30`) otherwise. Set either value to `0` to disable that fast poll and fall back to the regular sync interval from `SYNC_INTERVAL_MINUTES` (default `15` minutes). Set these values in `/etc/dscos/frame.env` and restart `dscos`. The console Status tab always polls every 5 seconds.
- Each frame probes clock time every 2 seconds against authenticated `/api/sync/time` using the serial timer helper alongside the canvas poll. The route applies an ingress cap and per-token quota before registry authentication and shares its response and rate-limit logic with `/api/time`. Frames on an older console without the sync route keep clock samples from sync pulls.
- Problem labels: Offline means no report for more than three poll intervals. Out of date means the rendering revision trails the delivered revision after `effectiveAt`. Clock drift risk means poor quality or uncertainty above 50 ms. Wrong aspect ratio means the viewport differs from 9 by 16 by more than 1 percent. No report yet means the frame never sent a canvas report. Unpublished changes means the library differs from the deployed snapshot. Frame missing means the instance is gone or was revoked.
- Revoking an instance with `DELETE /api/instances/<id>` deletes its `canvas_state` row. Remove or replace any revoked frame still assigned to a slot before deploying again; otherwise the deploy fails with `E_UNKNOWN_FRAME`. A canvas whose only member was revoked disappears from the Status tab until you assign a new frame and deploy.
- Canvas state is derived data. Backups cover the authoring library through frame documents. A rebuild on the next deploy restores delivery rows.
- The frame management UI on `:8808` shows enrollment, the active canvas or local layout, and a "This frame" dashboard. Its preview uses the same renderer as the display and never reports canvas framing to the console. `GET /api/frames` includes additive `output` and `enrollment` metadata, and malformed canvas state is ignored instead of failing the request.
- Local frame routes under `/api/admin/frame` (`fleet`, `status`, `actions`, and `actions/[commandId]/cancel`) back the local dashboard with local telemetry, sync state, and command history. Local dashboard actions validate the same action payloads as the console, execute through the frame's local command executor, and record history in the local SQLite `instance_commands` table. Conflict resolution remains on the console.
- The editor keeps local editing available through a toggle while live canvas output is showing. Scheduled canvases become live once `effectiveAt` passes using the console clock offset, and the frame directory revalidates output and enrollment state. Previews use the shared canvas renderer without posting display reports, drop stale album names and expired reports, and follow screen rotation for Identify markers.

## Storage GC

Run `mural storage report` before cleanup and `mural storage gc --dry-run` before applying. Keep the dry-run JSON with maintenance records.

The installer adds BleachBit from Debian. The CLI invokes only `apt.clean`, `apt.autoclean`, `system.tmp`, `system.rotated_logs`, `system.trash`, and `thumbnails.cache`, after resolving those IDs from `bleachbit --list-cleaners`. Report output lists IDs absent from the installed image under `missingCleaners` and apply skips them. It never uses shredding, free-space wiping, presets, wildcards, or `--all-but-warning`.

Runtime and OS cleanup share the update lock. Updates refuse to stage below the target free space (2 GiB on 8 GB-class devices) and point the operator to `mural storage gc`.

Fixture tests prove classification, retention, and two-phase trash. A real Dell Wyse 3040 run is required before release to verify eMMC behavior, installed layout, BleachBit cleaner IDs on the Debian image, and update headroom.
