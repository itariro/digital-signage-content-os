import fs from 'node:fs'
import path from 'node:path'

const DEVELOPMENT_TOP_LEVEL = [
  'docs',
  'tests',
  'examples',
  '.data',
  '.github',
  '.superpowers',
  'before-and-after',
  'greploop',
  'greploop-apps',
  'unslop',
  'evidence-driven-testing',
  'new-feature',
  'code-structure',
  'scripts',
]

const DEVELOPMENT_FILES = ['AGENTS.md', 'CLAUDE.md', 'README.md']

export function isAppleDouble(relative: string): boolean {
  const normalized = relative.replace(/\\/g, '/').replace(/^\.\//, '')
  if (normalized === '__MACOSX' || normalized.startsWith('__MACOSX/') || normalized.includes('/__MACOSX/')) {
    return true
  }
  const base = normalized.split('/').pop() ?? normalized
  return base.startsWith('._')
}

export function isDevelopmentOnly(relative: string): boolean {
  const normalized = relative.replace(/\\/g, '/').replace(/^\.\//, '')
  if (normalized === '.git' || normalized.startsWith('.git/')) return true
  if (normalized === '.next/cache' || normalized.startsWith('.next/cache/')) return true
  if (normalized === 'node_modules' || normalized.startsWith('node_modules/')) return true
  for (const dir of DEVELOPMENT_TOP_LEVEL) {
    if (normalized === dir || normalized.startsWith(`${dir}/`)) return true
  }
  if (DEVELOPMENT_FILES.includes(normalized)) return true
  if (normalized.startsWith('.vscode/') || normalized.startsWith('.idea/')) return true
  if (normalized.endsWith('.map')) return true
  if (normalized === '__tests__' || normalized.startsWith('__tests__/') || normalized.includes('/__tests__/')) return true
  if (/\.(test|spec)\.[cm]?[jt]sx?$/.test(normalized)) return true
  return false
}

/** Top-level paths a deployed source tree leaves out: build/install outputs
 * plus every development-only path owned by this manifest. */
export function deployExclusions(): string[] {
  return ['.git', 'node_modules', '.next', ...DEVELOPMENT_TOP_LEVEL, ...DEVELOPMENT_FILES]
}

// Release archives drop node_modules, but an installed runtime needs its
// production dependencies. Measure them; only prune them from archives.
export function isRuntimeExcluded(relative: string): boolean {
  const normalized = relative.replace(/\\/g, '/').replace(/^\.\//, '')
  if (normalized === 'node_modules' || normalized.startsWith('node_modules/')) return false
  return isDevelopmentOnly(relative)
}

export function pruneRuntimeExcludes(root: string): string[] {
  const removed: string[] = []
  const walk = (dir: string) => {
    if (!fs.existsSync(dir)) return
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      const relative = path.relative(root, full).replace(/\\/g, '/')
      if (isDevelopmentOnly(relative) || isAppleDouble(relative)) {
        fs.rmSync(full, { recursive: true, force: true })
        removed.push(relative)
        continue
      }
      if (entry.isDirectory()) walk(full)
    }
  }
  walk(root)
  return removed.sort((a, b) => a.localeCompare(b))
}
