import { execFile } from 'node:child_process'
import { BLEACHBIT_ALLOWLIST } from './policy'

export interface ExecResult {
  stdout: string
  stderr: string
}

export type ExecFileFn = (file: string, args: string[]) => Promise<ExecResult>

const runExecFile: ExecFileFn = (file, args) =>
  new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      { encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) reject(new Error(String(stderr || stdout || error.message)))
        else resolve({ stdout: String(stdout), stderr: String(stderr) })
      },
    )
  })

export function bleachbitBin(): string {
  return process.env.MURAL_BLEACHBIT_BIN || '/usr/bin/bleachbit'
}

export function assertAllowedIds(ids: string[]): void {
  const allowed = new Set<string>(BLEACHBIT_ALLOWLIST)
  const rejected = ids.filter((id) => !allowed.has(id))
  if (rejected.length) throw new Error(`BleachBit cleaner not allowlisted: ${rejected.join(', ')}`)
}

export async function discoverCleaners(
  exec: ExecFileFn = runExecFile,
): Promise<{ available: boolean; cleaners: string[] }> {
  try {
    const { stdout } = await exec(bleachbitBin(), ['--list-cleaners'])
    return {
      available: true,
      cleaners: stdout
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => /^[a-z0-9_-]+\.[a-z0-9_-]+$/i.test(line)),
    }
  } catch {
    return { available: false, cleaners: [] }
  }
}

export async function listCleaners(exec: ExecFileFn = runExecFile): Promise<string[]> {
  const discovered = await discoverCleaners(exec)
  return discovered.cleaners
}

export function resolveAllowlist(available: string[]): string[] {
  const set = new Set(available)
  return BLEACHBIT_ALLOWLIST.filter((id) => set.has(id))
}

export function parsePreviewBytes(output: string): number {
  const units: Record<string, number> = {
    b: 1,
    kb: 1024,
    kib: 1024,
    mb: 1024 ** 2,
    mib: 1024 ** 2,
    gb: 1024 ** 3,
    gib: 1024 ** 3,
  }
  const re = /([\d.]+)\s*(KiB|MiB|GiB|KB|MB|GB|B)\b/gi
  const aggregate = output.match(/\b(?:total|disk space to be recovered|space to be recovered)\b[^0-9]*([\d.]+)\s*(KiB|MiB|GiB|KB|MB|GB|B)\b/i)
  if (aggregate) {
    const amount = Number(aggregate[1])
    const multiplier = units[aggregate[2].toLowerCase()] ?? 1
    if (Number.isFinite(amount)) return Math.round(amount * multiplier)
  }
  let total = 0
  for (const match of output.matchAll(re)) {
    const amount = Number(match[1])
    const multiplier = units[match[2].toLowerCase()] ?? 1
    if (Number.isFinite(amount)) total += Math.round(amount * multiplier)
  }
  return total
}

export async function preview(id: string, exec: ExecFileFn = runExecFile): Promise<{ bytes: number; output: string }> {
  assertAllowedIds([id])
  const { stdout } = await exec(bleachbitBin(), ['--preview', id])
  return { bytes: parsePreviewBytes(stdout), output: stdout }
}

export async function clean(ids: string[], exec: ExecFileFn = runExecFile): Promise<{ output: string }> {
  assertAllowedIds(ids)
  if (!ids.length) return { output: '' }
  const { stdout, stderr } = await exec(bleachbitBin(), ['--clean', ...ids])
  return { output: `${stdout}\n${stderr}`.trim() }
}
