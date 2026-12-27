import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { isDevelopmentOnly, isRuntimeExcluded, pruneRuntimeExcludes } from '../runtime-manifest'

describe('pruneRuntimeExcludes', () => {
  let root: string

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'mural-runtime-manifest-'))
  })

  afterEach(() => {
    if (root) fs.rmSync(root, { recursive: true, force: true })
  })

  it('separates installed runtime measurement from archive exclusions', () => {
    expect(isDevelopmentOnly('node_modules/pkg/index.js')).toBe(true)
    expect(isRuntimeExcluded('node_modules/pkg/index.js')).toBe(false)
    expect(isRuntimeExcluded('docs/guide.md')).toBe(true)
    expect(isRuntimeExcluded('lib/x.js.map')).toBe(true)
    expect(isRuntimeExcluded('lib/kiosk/cli.ts')).toBe(false)
  })

  it('prunes node_modules from release archives', () => {
    const dependency = path.join(root, 'node_modules', 'pkg', 'index.js')
    fs.mkdirSync(path.dirname(dependency), { recursive: true })
    fs.writeFileSync(dependency, 'x')

    const removed = pruneRuntimeExcludes(root)

    expect(fs.existsSync(dependency)).toBe(false)
    expect(removed).toContain('node_modules')
  })

  it('removes development-only files and keeps runtime files', () => {
    const excluded = [
      path.join(root, 'docs', 'guide.md'),
      path.join(root, 'lib', 'a', 'b', '__tests__', 'x.ts'),
      path.join(root, 'lib', 'x.js.map'),
    ]
    const kept = path.join(root, 'lib', 'keep.ts')
    for (const target of [...excluded, kept]) {
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.writeFileSync(target, 'x')
    }

    const removed = pruneRuntimeExcludes(root)

    for (const target of excluded) expect(fs.existsSync(target)).toBe(false)
    expect(fs.existsSync(kept)).toBe(true)
    expect(removed).toEqual(expect.arrayContaining(['docs', 'lib/a/b/__tests__/x.ts', 'lib/x.js.map']))
    expect(removed).not.toContain('lib/keep.ts')
  })

  it('excludes non-runtime tracked paths from release archives', () => {
    const excluded = [
      '.data/frame-store.json',
      '.data/media/a.jpg',
      '.github/workflows/release.yml',
      '.superpowers/state.json',
      'before-and-after/SKILL.md',
      'greploop/SKILL.md',
      'greploop-apps/SKILL.md',
      'unslop/SKILL.md',
      'evidence-driven-testing/SKILL.md',
      'new-feature/SKILL.md',
      'code-structure/SKILL.md',
      'scripts/release.ts',
      'AGENTS.md',
      'CLAUDE.md',
      'README.md',
    ]
    for (const file of excluded) expect(isDevelopmentOnly(file), file).toBe(true)
    expect(isRuntimeExcluded('.data/frame-store.json')).toBe(true)
    for (const file of ['package.json', 'lib/kiosk/cli.ts', 'app/page.tsx', 'drizzle/sqlite/0000_init.sql', 'public/logo.svg']) {
      expect(isDevelopmentOnly(file), file).toBe(false)
    }
  })
})
