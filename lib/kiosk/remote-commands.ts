import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import type { InstanceAction } from '@/lib/console/telemetry-types'
import { APP_VERSION } from '@/lib/version'
import { collectFrameTelemetry } from './telemetry'
import { fetchLatestRelease, readInstallerVersion } from './updater'
import { isUpdateAvailableFor } from './updates'

export interface RemoteCommandInput {
  id: string
  action: InstanceAction
  payload?: Record<string, unknown> | null
}

export interface RemoteCommandOutcome {
  ok: boolean
  summary: string
  stdout?: string
  stderr?: string
  data?: Record<string, unknown>
}

export interface RemoteCommandDeps {
  platform?: NodeJS.Platform
  execFile?: (cmd: string, args: string[], timeoutMs?: number) => { status: number; stdout: string; stderr: string }
  scheduleDetached?: (cmd: string, args: string[], delayMs?: number) => void
  runSync?: () => Promise<string | undefined>
  fetchRelease?: typeof fetchLatestRelease
}

function defaultExecFile(cmd: string, args: string[], timeoutMs = 15_000): { status: number; stdout: string; stderr: string } {
  try {
    const stdout = execFileSync(cmd, args, { encoding: 'utf8', timeout: timeoutMs, stdio: ['ignore', 'pipe', 'pipe'] })
    return { status: 0, stdout: stdout ?? '', stderr: '' }
  } catch (err: unknown) {
    const e = err as { status?: number; stdout?: string | Buffer; stderr?: string | Buffer; message?: string }
    return {
      status: typeof e.status === 'number' ? e.status : 1,
      stdout: e.stdout ? String(e.stdout) : '',
      stderr: e.stderr ? String(e.stderr) : (e.message ?? 'command failed'),
    }
  }
}

function defaultScheduleDetached(cmd: string, args: string[], delayMs = 1500): void {
  const t = setTimeout(() => {
    try {
      const child = spawn(cmd, args, { detached: true, stdio: 'ignore' })
      child.unref()
    } catch (e: unknown) {
      console.error(`failed to spawn detached ${cmd}:`, e)
    }
  }, delayMs)
  if (typeof t.unref === 'function') t.unref()
}

async function runDatabaseMaintenance(fix: boolean): Promise<{ integrityOk: boolean; detail: string; checkpointed: boolean }> {
  try {
    const { getDatabaseMode } = await import('@/lib/db/mode')
    if (getDatabaseMode() !== 'sqlite') {
      return { integrityOk: true, detail: 'postgres mode (no local sqlite file)', checkpointed: false }
    }
    const { getSqliteRaw } = await import('@/lib/db/sqlite')
    const db = getSqliteRaw()
    const row = db.prepare('PRAGMA integrity_check').get() as Record<string, unknown> | undefined
    const integrityOk = Boolean(row && Object.values(row)[0] === 'ok')
    let checkpointed = false
    if (fix) {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
      checkpointed = true
    }
    return {
      integrityOk,
      detail: integrityOk ? 'SQLite integrity_check passed' : `integrity_check returned ${JSON.stringify(row)}`,
      checkpointed,
    }
  } catch (e: unknown) {
    return { integrityOk: false, detail: e instanceof Error ? e.message : String(e), checkpointed: false }
  }
}

async function clearFailedSyncItems(): Promise<number> {
  try {
    const { getDatabaseMode } = await import('@/lib/db/mode')
    if (getDatabaseMode() !== 'sqlite') return 0
    const { getSqliteRaw } = await import('@/lib/db/sqlite')
    const db = getSqliteRaw()
    const info = db
      .prepare("UPDATE sync_queue SET status = 'pending', attempts = 0, next_attempt_at = ? WHERE status = 'failed'")
      .run(Date.now())
    return info.changes ?? 0
  } catch {
    return 0
  }
}

export async function executeRemoteCommand(
  cmd: RemoteCommandInput,
  deps: RemoteCommandDeps = {},
): Promise<RemoteCommandOutcome> {
  const platform = deps.platform ?? process.platform
  const exec = deps.execFile ?? defaultExecFile
  const schedule = deps.scheduleDetached ?? defaultScheduleDetached
  const payload = cmd.payload ?? {}

  switch (cmd.action) {
    case 'sync_now': {
      if (deps.runSync) {
        const cursor = await deps.runSync()
        return { ok: true, summary: 'Sync cycle completed', data: { cursor: cursor ?? null } }
      }
      const endpoint = process.env.SYNC_ENDPOINT
      const token = process.env.SYNC_TOKEN
      const instanceId = process.env.INSTANCE_ID
      if (!endpoint || !token || !instanceId) {
        return { ok: false, summary: 'Sync environment variables are not configured on this frame' }
      }
      const { runSyncCycle } = await import('@/lib/sync/client')
      const cursor = await runSyncCycle({ endpoint, token, instanceId }, undefined, { skipTelemetry: true })
      return { ok: true, summary: 'Sync cycle completed', data: { cursor: cursor ?? null } }
    }

    case 'db_checkpoint': {
      const res = await runDatabaseMaintenance(true)
      return {
        ok: res.integrityOk,
        summary: res.checkpointed ? `${res.detail}; WAL checkpointed` : res.detail,
        data: res,
      }
    }

    case 'clear_sync_errors': {
      const resetCount = await clearFailedSyncItems()
      return {
        ok: true,
        summary: resetCount > 0 ? `Reset ${resetCount} failed sync item(s) to pending` : 'No failed sync items to reset',
        data: { resetCount },
      }
    }

    case 'app_diagnostics': {
      const fix = Boolean(payload.fix)
      const telemetry = await collectFrameTelemetry()
      const dbMaint = await runDatabaseMaintenance(fix)
      const fixesApplied: string[] = []

      if (fix) {
        if (dbMaint.checkpointed) fixesApplied.push('SQLite WAL checkpoint truncated')
        const resetCount = await clearFailedSyncItems()
        if (resetCount > 0) fixesApplied.push(`Re-queued ${resetCount} failed sync item(s)`)
        const lockPath = '/var/lib/dscos-updates/update.lock'
        if (platform === 'linux' && fs.existsSync(lockPath)) {
          try {
            const rawPid = fs.readFileSync(lockPath, 'utf8').trim()
            const pid = Number(rawPid)
            let alive = false
            if (Number.isInteger(pid) && pid > 0) {
              try { process.kill(pid, 0); alive = true } catch { alive = false }
            }
            if (!alive) {
              fs.rmSync(lockPath, { force: true })
              fixesApplied.push('Removed stale update lock')
            }
          } catch {
            // ignore
          }
        }
      }

      const checks = [
        ...(telemetry.details?.healthChecks ?? []),
        { name: 'sqlite_integrity', ok: dbMaint.integrityOk, critical: true, detail: dbMaint.detail },
      ]
      const allOk = checks.every((c) => c.ok)
      const summary = fix
        ? `${allOk ? 'Diagnostics passed' : 'Diagnostics found issues'}; applied ${fixesApplied.length} fix(es)`
        : `${allOk ? 'All diagnostic checks passed' : 'One or more diagnostic checks failed'}`

      return {
        ok: allOk,
        summary,
        data: {
          appStatus: telemetry.appStatus,
          systemStatus: telemetry.systemStatus,
          checks,
          fixesApplied,
        },
      }
    }

    case 'app_update_check': {
      const fetcher = deps.fetchRelease ?? fetchLatestRelease
      const info = await fetcher(globalThis.fetch)
      const installerVersion = readInstallerVersion()
      const updateAvailable = isUpdateAvailableFor(APP_VERSION, installerVersion, info.version)
      return {
        ok: true,
        summary: updateAvailable ? `Update available: v${info.version} (current v${APP_VERSION})` : `Up to date (v${APP_VERSION})`,
        data: {
          currentVersion: APP_VERSION,
          installerVersion,
          latestVersion: info.version,
          updateAvailable,
          assetUrl: info.assetUrl,
        },
      }
    }

    case 'app_update_apply': {
      if (platform !== 'linux') {
        return { ok: false, summary: 'Remote app updates are only supported on Linux kiosk frames' }
      }
      const args = ['update', 'apply', '--yes', '--json']
      if (typeof payload.version === 'string' && payload.version.trim()) {
        args.push('--version', payload.version.trim())
      }
      schedule('kiosk', args, 1000)
      return {
        ok: true,
        summary: 'Update scheduled on frame; service will restart after applying release',
        data: { scheduledCommand: `kiosk ${args.join(' ')}` },
      }
    }

    case 'app_update_rollback': {
      if (platform !== 'linux') {
        return { ok: false, summary: 'Remote update rollback is only supported on Linux kiosk frames' }
      }
      schedule('kiosk', ['update', 'rollback', '--yes', '--json'], 1000)
      return {
        ok: true,
        summary: 'Rollback scheduled on frame; service will restart on previous release',
      }
    }

    case 'app_restart': {
      if (platform !== 'linux') {
        return { ok: false, summary: 'Service restart is only supported on Linux systemd frames' }
      }
      schedule('systemctl', ['restart', 'dscos'], 1000)
      return { ok: true, summary: 'App service restart scheduled (dscos.service)' }
    }

    case 'device_reboot': {
      if (platform !== 'linux') {
        return { ok: false, summary: 'Device reboot is only supported on Linux kiosk frames' }
      }
      schedule('systemctl', ['reboot'], 1500)
      return { ok: true, summary: 'Device reboot scheduled; frame will reconnect after boot' }
    }

    case 'display_reload': {
      if (platform !== 'linux') {
        return { ok: false, summary: 'Display browser reload is only supported on Linux kiosk frames' }
      }
      const r = exec('pkill', ['-HUP', 'surf'])
      return {
        ok: r.status === 0,
        summary: r.status === 0 ? 'Sent reload signal to kiosk display browser' : 'Could not signal kiosk browser (not running)',
        stdout: r.stdout,
        stderr: r.stderr,
      }
    }

    case 'fetch_logs': {
      const linesRaw = typeof payload.lines === 'number' ? payload.lines : 80
      const lines = Math.min(300, Math.max(10, Math.floor(linesRaw)))
      if (platform !== 'linux') {
        const telemetry = await collectFrameTelemetry()
        return {
          ok: true,
          summary: `Collected runtime status snapshot (journalctl unavailable on ${platform})`,
          stdout: JSON.stringify({
            hostname: telemetry.hostname,
            appVersion: telemetry.appVersion,
            uptimeSeconds: telemetry.uptimeSeconds,
            appStatus: telemetry.appStatus,
            syncStatus: telemetry.syncStatus,
            syncError: telemetry.syncError,
          }, null, 2),
        }
      }
      const r = exec('journalctl', ['-u', 'dscos', '-n', String(lines), '--no-pager'])
      return {
        ok: r.status === 0,
        summary: r.status === 0 ? `Fetched last ${lines} log lines from dscos.service` : 'Failed to read journalctl logs',
        stdout: r.stdout.slice(-16_000),
        stderr: r.stderr.slice(-2_000),
      }
    }
  }
}
