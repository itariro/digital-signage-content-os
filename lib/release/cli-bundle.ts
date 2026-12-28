import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

// Keep native/heavy runtime packages external, where the prepared standalone
// tree resolves them. zod is bundled too: Next traces it into server chunks
// without leaving a top-level zod package in standalone node_modules, so an
// external require("zod") fails on bare frames.
export const CLI_BUNDLE_EXTERNALS = [
  '--external:better-sqlite3',
  '--external:drizzle-orm',
  '--external:drizzle-orm/*',
  '--external:pg',
]

// pnpm keeps esbuild under its virtual store instead of linking a .bin entry
// at the root unless it is a direct dependency. Check both places.
export function findEsbuild(root: string): string | null {
  for (const base of [root, process.cwd()]) {
    const bin = path.join(base, 'node_modules', '.bin', 'esbuild')
    if (fs.existsSync(bin)) return bin
    const pnpm = path.join(base, 'node_modules', '.pnpm')
    try {
      for (const entry of fs.readdirSync(pnpm).sort().reverse()) {
        if (!entry.startsWith('esbuild@')) continue
        const candidate = path.join(pnpm, entry, 'node_modules', 'esbuild', 'bin', 'esbuild')
        if (fs.existsSync(candidate)) return candidate
      }
    } catch {
      // no pnpm store here
    }
  }
  return null
}

export interface CliBundleResult {
  ok: boolean
  output?: string
  error?: string
}

// Compile the management CLI into <outDir>/kiosk/cli.js so an updated frame
// can refresh `kiosk` without keeping TypeScript and other build dependencies.
// Bundle with esbuild so @/ path aliases and local imports resolve into a
// single file. Shared by release packaging (lib/release/archive.ts) and the
// installer's build_kiosk_cli.
export function bundleCli(opts: { root: string; outDir: string }): CliBundleResult {
  const root = path.resolve(opts.root)
  const outDir = path.resolve(opts.outDir)
  const esbuild = findEsbuild(root)
  const entry = path.join(root, 'lib', 'kiosk', 'cli.ts')
  if (!esbuild) return { ok: false, error: 'esbuild not found' }
  if (!fs.existsSync(entry)) return { ok: false, error: `CLI entry missing at ${entry}` }
  const output = path.join(outDir, 'kiosk', 'cli.js')
  try {
    fs.mkdirSync(path.dirname(output), { recursive: true })
    const args = [
      entry,
      '--bundle',
      '--platform=node',
      '--target=node24',
      '--format=cjs',
      `--outfile=${output}`,
      ...CLI_BUNDLE_EXTERNALS,
      `--alias:@=${root}`,
    ]
    const tsconfig = path.join(root, 'tsconfig.json')
    if (fs.existsSync(tsconfig)) args.push(`--tsconfig=${tsconfig}`)
    execFileSync(esbuild, args, { cwd: root, stdio: 'pipe' })
    if (!fs.existsSync(output)) return { ok: false, error: 'esbuild produced no CLI bundle' }
    return { ok: true, output }
  } catch (e: unknown) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}
