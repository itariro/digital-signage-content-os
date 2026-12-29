import { execFile as execFileCallback } from 'node:child_process'
import fs from 'node:fs'
import type { InstanceAction } from '@/lib/console/telemetry-types'
import { APP_VERSION } from '@/lib/version'
import { collectFrameTelemetry } from './telemetry'
import { fetchLatestRelease, isValidReleaseVersion, readInstallerVersion } from './updater'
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

type SyncRunResult = string | null | undefined | {
  status?: 'completed' | 'skipped'
  cursor?: string | null
}

export type ExecResult = { status: number; stdout: string; stderr: string }
type ExecFileDep = (cmd: string, args: string[], timeoutMs?: number) => ExecResult | Promise<ExecResult>

export interface RemoteCommandDeps {
  platform?: NodeJS.Platform
  execFile?: ExecFileDep
  runSync?: () => Promise<SyncRunResult>
  fetchRelease?: typeof fetchLatestRelease
}

export const REMOTE_ACTION_HELPER = process.env.DSCOS_REMOTE_ACTION_BIN || '/usr/local/bin/dscos-remote-action'

// Async so the frame's display port keeps answering polls and assets while a
// command (Fetch Logs especially) runs. Injected deps may stay synchronous.
function defaultExecFile(cmd: string, args: string[], timeoutMs = 15_000): Promise<ExecResult> {
  return new Promise((resolve) => {
    execFileCallback(
      cmd,
      args,
      { encoding: 'utf8', timeout: timeoutMs },
      (err, stdout, stderr) => {
        if (!err) {
          resolve({ status: 0, stdout: stdout ?? '', stderr: stderr ?? '' })
          return
        }
        const e = err as NodeJS.ErrnoException & { status?: number; stdout?: string | Buffer; stderr?: string | Buffer }
        const exitCode = typeof e.status === 'number'
          ? e.status
          : typeof e.code === 'number' ? e.code : 1
        resolve({
          status: exitCode,
          stdout: stdout ?? (e.stdout ? String(e.stdout) : ''),
          stderr: stderr ?? (e.stderr ? String(e.stderr) : (err.message || 'command failed')),
        })
      },
    )
  })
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

interface QueueResetResult {
  status: 'reset' | 'none' | 'skipped' | 'error'
  resetCount: number
  detail: string
}

async function clearFailedSyncItems(): Promise<QueueResetResult> {
  try {
    const { getDatabaseMode } = await import('@/lib/db/mode')
    if (getDatabaseMode() !== 'sqlite') {
      return { status: 'skipped', resetCount: 0, detail: 'sync_queue lives in the console database; frame mode is postgres' }
    }
    const { resetFailed } = await import('@/lib/sync/queue')
    const resetCount = await resetFailed()
    return {
      status: resetCount > 0 ? 'reset' : 'none',
      resetCount,
      detail: resetCount > 0
        ? `Reset ${resetCount} failed sync item(s); conflicts stay until resolved on the console`
        : 'No failed sync items to reset (conflicts resolve on the console)',
    }
  } catch (e: unknown) {
    return { status: 'error', resetCount: 0, detail: e instanceof Error ? e.message : String(e) }
  }
}

function syncRunOutcome(result: SyncRunResult): RemoteCommandOutcome {
  if (result && typeof result === 'object' && result.status === 'skipped') {
    return { ok: false, summary: 'Sync cycle already in progress', data: { skipped: true } }
  }
  const cursor = typeof result === 'string' ? result : (result && typeof result === 'object' ? result.cursor ?? null : null)
  return { ok: true, summary: 'Sync cycle completed', data: { cursor } }
}

async function privilegedAction(
  exec: ExecFileDep,
  label: string,
  args: string[],
): Promise<RemoteCommandOutcome> {
  const argv = ['-n', REMOTE_ACTION_HELPER, ...args]
  const r = await exec('sudo', argv, 20_000)
  if (r.status !== 0) {
    return {
      ok: false,
      summary: `${label} was rejected by the privileged helper`,
      stdout: r.stdout.slice(-16_000),
      stderr: r.stderr.slice(-2_000),
      data: { command: `sudo ${argv.join(' ')}`, status: r.status },
    }
  }
  return {
    ok: true,
    summary: `${label} accepted by the privileged helper`,
    stdout: r.stdout.slice(-16_000),
    stderr: r.stderr.slice(-2_000),
    data: { command: `sudo ${argv.join(' ')}` },
  }
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (e: unknown) {
    // EPERM means the process exists but belongs to another user. Only ESRCH
    // proves it is gone; anything else must not remove a live update lock.
    return (e as NodeJS.ErrnoException).code !== 'ESRCH'
  }
}

export async function executeRemoteCommand(
  cmd: RemoteCommandInput,
  deps: RemoteCommandDeps = {},
): Promise<RemoteCommandOutcome> {
  const platform = deps.platform ?? process.platform
  const exec = deps.execFile ?? defaultExecFile
  const payload = cmd.payload ?? {}

  switch (cmd.action) {
    case 'sync_now': {
      if (deps.runSync) return syncRunOutcome(await deps.runSync())
      const endpoint = process.env.SYNC_ENDPOINT
      const token = process.env.SYNC_TOKEN
      const instanceId = process.env.INSTANCE_ID
      if (!endpoint || !token || !instanceId) {
        return { ok: false, summary: 'Sync environment variables are not configured on this frame' }
      }
      const { runSyncCycle } = await import('@/lib/sync/client')
      return syncRunOutcome(await runSyncCycle({ endpoint, token, instanceId }, undefined, { skipTelemetry: true }))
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
      const res = await clearFailedSyncItems()
      return {
        ok: res.status === 'reset' || res.status === 'none',
        summary: res.detail,
        data: { status: res.status, resetCount: res.resetCount },
      }
    }

    case 'app_diagnostics': {
      const fix = Boolean(payload.fix)
      const telemetry = await collectFrameTelemetry()
      const dbMaint = await runDatabaseMaintenance(fix)
      const fixesApplied: string[] = []

      if (fix) {
        if (dbMaint.checkpointed) fixesApplied.push('SQLite WAL checkpoint truncated')
        const reset = await clearFailedSyncItems()
        if (reset.status === 'reset') fixesApplied.push(`Re-queued ${reset.resetCount} failed sync item(s)`)
        if (reset.status === 'error') fixesApplied.push(`Sync queue reset failed: ${reset.detail}`)
        const lockPath = '/var/lib/dscos-updates/update.lock'
        if (platform === 'linux' && fs.existsSync(lockPath)) {
          try {
            const rawPid = fs.readFileSync(lockPath, 'utf8').trim()
            const pid = Number(rawPid)
            if (Number.isInteger(pid) && pid > 0 && !isProcessAlive(pid)) {
              fs.rmSync(lockPath, { force: true })
              fixesApplied.push('Removed stale update lock')
            }
          } catch {
            // ignore lock-file access errors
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
      const rawVersion = typeof payload.version === 'string' ? payload.version.trim() : ''
      if (rawVersion && !isValidReleaseVersion(rawVersion)) {
        return { ok: false, summary: `Invalid release version: ${rawVersion}` }
      }
      return privilegedAction(
        exec,
        'Update',
        rawVersion ? ['update-apply', rawVersion] : ['update-apply'],
      )
    }

    case 'app_update_rollback': {
      if (platform !== 'linux') {
        return { ok: false, summary: 'Remote update rollback is only supported on Linux kiosk frames' }
      }
      return privilegedAction(exec, 'Rollback', ['update-rollback'])
    }

    case 'app_restart': {
      if (platform !== 'linux') {
        return { ok: false, summary: 'Service restart is only supported on Linux systemd frames' }
      }
      return privilegedAction(exec, 'App restart', ['app-restart'])
    }

    case 'device_reboot': {
      if (platform !== 'linux') {
        return { ok: false, summary: 'Device reboot is only supported on Linux systemd frames' }
      }
      return privilegedAction(exec, 'Device reboot', ['device-reboot'])
    }

    case 'display_reload': {
      if (platform !== 'linux') {
        return { ok: false, summary: `Display reload is only supported on Linux frames (running on ${platform})` }
      }
      const r = await exec('pkill', ['-HUP', 'surf'])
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
      const helper = await exec('sudo', ['-n', REMOTE_ACTION_HELPER, 'logs', String(lines)], 20_000)
      // Source checkouts and older frames can lack the helper's logs action.
      // Fall back to reading the journal directly when the service account already can.
      const r = helper.status === 0
        ? helper
        : await exec('journalctl', ['-u', 'dscos', '-n', String(lines), '--no-pager'])
      return {
        ok: r.status === 0,
        summary: r.status === 0 ? `Fetched last ${lines} log lines from dscos.service` : 'Failed to read dscos logs',
        stdout: r.stdout.slice(-16_000),
        stderr: r.stderr.slice(-2_000),
      }
    }

    default: {
      const action = String((cmd as { action?: unknown }).action ?? 'unknown')
      return { ok: false, summary: `Unsupported remote command: ${action}` }
    }
  }
}
