import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { APP_VERSION } from '@/lib/version'
import { KIOSK_CAPABILITIES } from '@/lib/device-capabilities'
import { evaluateHealth } from './health'
import { readInstallerVersion, readUpdateState } from './updater'
import type { InstanceTelemetryPayload, SystemHealthStatus } from '@/lib/console/telemetry-types'

let prevCpuTotals: { idle: number; total: number } | null = null

export function sampleCpuUsagePct(): number | null {
  const cpus = os.cpus()
  if (!cpus.length) return null
  let idle = 0
  let total = 0
  for (const cpu of cpus) {
    idle += cpu.times.idle
    total += cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.irq + cpu.times.idle
  }
  if (prevCpuTotals && total > prevCpuTotals.total) {
    const deltaIdle = idle - prevCpuTotals.idle
    const deltaTotal = total - prevCpuTotals.total
    prevCpuTotals = { idle, total }
    const pct = ((deltaTotal - deltaIdle) / deltaTotal) * 100
    return Math.round(Math.min(100, Math.max(0, pct)) * 10) / 10
  }
  prevCpuTotals = { idle, total }
  // First sample fallback: approximate from 1-min load average / core count
  const load1 = os.loadavg()[0] ?? 0
  const approx = (load1 / cpus.length) * 100
  return Math.round(Math.min(100, Math.max(0, approx)) * 10) / 10
}

export function readStorageStats(targetPath = process.env.FRAME_DATA_DIR || process.cwd()): {
  totalBytes: number | null
  freeBytes: number | null
  usedBytes: number | null
} {
  try {
    const statfs = (fs as unknown as { statfsSync?: (p: string) => { bsize: number; blocks: number; bavail: number } }).statfsSync
    if (typeof statfs !== 'function') return { totalBytes: null, freeBytes: null, usedBytes: null }
    const s = statfs(fs.existsSync(/*turbopackIgnore: true*/ targetPath) ? targetPath : '/')
    const totalBytes = s.blocks * s.bsize
    const freeBytes = s.bavail * s.bsize
    const usedBytes = Math.max(0, totalBytes - freeBytes)
    return { totalBytes, freeBytes, usedBytes }
  } catch {
    return { totalBytes: null, freeBytes: null, usedBytes: null }
  }
}

export function deriveSyncStatus(input: {
  running: boolean
  lastError: string | null
  lastSyncAt: string | null
  conflictCount: number
}): 'running' | 'error' | 'conflicts' | 'success' | 'idle' {
  if (input.running) return 'running'
  if (input.lastError) return 'error'
  if (input.conflictCount > 0) return 'conflicts'
  return input.lastSyncAt ? 'success' : 'idle'
}

function readInstalledVersion(appRoot: string, name: string): string | null {
  try {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(appRoot, 'node_modules', name, 'package.json'), 'utf8'),
    ) as { version?: unknown }
    return typeof pkg.version === 'string' && pkg.version.length > 0 ? pkg.version : null
  } catch {
    return null
  }
}

function cleanDeclaredVersion(spec: string | undefined): string | null {
  if (!spec) return null
  const trimmed = spec.trim()
  if (!/^[\^~]?\d+\.\d+/.test(trimmed)) return null
  return trimmed.replace(/^[\^~]/, '')
}

export function readPackageDependencies(): { nextVersion: string | null; dependencies: Record<string, string> } {
  const candidates = [
    process.env.DSCOS_APP_DIR ? path.join(process.env.DSCOS_APP_DIR, 'package.json') : null,
    path.join(process.cwd(), 'package.json'),
  ].filter(Boolean) as string[]

  for (const pkgPath of candidates) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { dependencies?: Record<string, string> }
      const deps = pkg.dependencies ?? {}
      const appRoot = path.dirname(pkgPath)
      const trackedKeys = ['next', 'react', 'react-dom', 'drizzle-orm', 'better-sqlite3', 'pg', 'zod', 'lucide-react', '@clerk/nextjs']
      const dependencies: Record<string, string> = {}
      let nextVersion: string | null = null
      for (const k of trackedKeys) {
        if (!deps[k]) continue
        const version = readInstalledVersion(appRoot, k) ?? cleanDeclaredVersion(deps[k])
        if (!version) continue
        if (k === 'next') nextVersion = version
        else dependencies[k] = version
      }
      return { nextVersion, dependencies }
    } catch {
      // try next candidate
    }
  }
  return { nextVersion: null, dependencies: {} }
}

function readOsPrettyName(): string {
  try {
    if (process.platform === 'linux' && fs.existsSync('/etc/os-release')) {
      const raw = fs.readFileSync('/etc/os-release', 'utf8')
      const match = raw.match(/^PRETTY_NAME=(.*)$/m)
      if (match?.[1]) return match[1].replace(/^"|"$/g, '').trim()
    }
  } catch {
    // ignore
  }
  return `${os.type()} ${os.release()}`
}

export function classifySystemStatus(cpuPct: number | null, memPct: number | null, storagePct: number | null): SystemHealthStatus {
  const metrics = [cpuPct, memPct, storagePct].filter((v): v is number => v !== null)
  if (!metrics.length) return 'unknown'
  if (metrics.some((v) => v >= 92)) return 'critical'
  if (metrics.some((v) => v >= 78)) return 'warning'
  return 'healthy'
}

export async function collectFrameTelemetry(): Promise<InstanceTelemetryPayload> {
  const cpus = os.cpus()
  const cpuUsagePct = sampleCpuUsagePct()
  const [loadAvg1m, loadAvg5m, loadAvg15m] = os.loadavg()

  const memoryTotalBytes = os.totalmem()
  const memoryFreeBytes = os.freemem()
  const memoryUsedBytes = Math.max(0, memoryTotalBytes - memoryFreeBytes)
  const memUsage = process.memoryUsage()
  const memoryPct = memoryTotalBytes > 0 ? (memoryUsedBytes / memoryTotalBytes) * 100 : null

  const storage = readStorageStats()
  const storagePct = storage.totalBytes && storage.usedBytes !== null ? (storage.usedBytes / storage.totalBytes) * 100 : null

  const { nextVersion, dependencies } = readPackageDependencies()
  const installerVersion = readInstallerVersion()
  const updateState = readUpdateState()
  // The remote release is owned by app_update_check. Routine telemetry only
  // reports the installed installer version, so it cannot overwrite the
  // console's checked latestVersion/updateAvailable result.
  const latestVersion = null

  let databaseOk = false
  try {
    const { getDatabaseMode } = await import('@/lib/db/mode')
    if (getDatabaseMode() === 'sqlite') {
      const { getSqliteRaw } = await import('@/lib/db/sqlite')
      getSqliteRaw().prepare('SELECT 1').get()
      databaseOk = true
    } else {
      databaseOk = true
    }
  } catch {
    databaseOk = false
  }

  let syncState = { lastSyncAt: null as string | null, lastError: null as string | null, running: false }
  let queueDepth = 0
  let conflictCountNum = 0
  let failedCountNum = 0
  try {
    const { getSyncState } = await import('@/lib/sync/client')
    const { pendingCount, conflictCount, failedCount } = await import('@/lib/sync/queue')
    syncState = getSyncState()
    ;[queueDepth, conflictCountNum, failedCountNum] = await Promise.all([pendingCount(), conflictCount(), failedCount()])
  } catch {
    // ignore if queue unavailable
  }

  const health = evaluateHealth({
    processRunning: true,
    portOpen: true,
    httpOk: true,
    configValid: Boolean(process.env.INSTANCE_ID && process.env.SYNC_ENDPOINT),
    databaseOk,
    cloudOk: !syncState.lastError,
  })

  const updateChannel = process.env.KIOSK_UPDATE_CHANNEL || 'stable'
  const syncIntervalMinutes = Number(process.env.SYNC_INTERVAL_MINUTES) || 15
  const syncEnabled = process.env.SYNC_ENABLED !== 'false'

  const updateAvailable = false

  return {
    reportedAt: new Date().toISOString(),
    uptimeSeconds: Math.floor(os.uptime()),
    appUptimeSeconds: Math.floor(process.uptime()),
    appStatus: health.state,
    systemStatus: classifySystemStatus(cpuUsagePct, memoryPct, storagePct),
    cpuUsagePct,
    loadAvg1m: Math.round((loadAvg1m ?? 0) * 100) / 100,
    loadAvg5m: Math.round((loadAvg5m ?? 0) * 100) / 100,
    loadAvg15m: Math.round((loadAvg15m ?? 0) * 100) / 100,
    cpuCores: cpus.length || null,
    memoryTotalBytes,
    memoryUsedBytes,
    memoryRssBytes: memUsage.rss,
    storageTotalBytes: storage.totalBytes,
    storageUsedBytes: storage.usedBytes,
    storageFreeBytes: storage.freeBytes,
    appVersion: APP_VERSION,
    installerVersion,
    nodeVersion: process.version,
    nextVersion,
    osName: readOsPrettyName(),
    osArch: os.arch(),
    hostname: os.hostname(),
    syncStatus: deriveSyncStatus({
      running: syncState.running,
      lastError: syncState.lastError,
      lastSyncAt: syncState.lastSyncAt,
      conflictCount: conflictCountNum,
    }),
    lastSyncAt: syncState.lastSyncAt,
    syncError: syncState.lastError,
    syncQueueDepth: queueDepth,
    syncConflictCount: conflictCountNum,
    updateAvailable,
    latestVersion,
    updateChannel,
    details: {
      capabilities: [...KIOSK_CAPABILITIES],
      cpuModel: cpus[0]?.model,
      heapUsedBytes: memUsage.heapUsed,
      syncEnabled,
      syncIntervalMinutes,
      syncFailedCount: failedCountNum,
      lastBackup: updateState?.lastBackup ?? null,
      healthChecks: health.checks,
      dependencies,
    },
  }
}
