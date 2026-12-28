import { describe, it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createReleaseArchive, verifyReleaseArchive } from '../archive'
import { pruneRuntimeExcludes, isDevelopmentOnly, deployExclusions } from '../../storage/runtime-manifest'

describe('runtime shrink packaging', () => {
  it('excludes development files from a release archive', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mural-pack-'))
    const out = path.join(root, 'dist')
    const git = (args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'pipe' })
    git(['init', '-q'])
    git(['config', 'user.email', 'test@example.com'])
    git(['config', 'user.name', 'Release Test'])
    fs.mkdirSync(path.join(root, '.next'), { recursive: true })
    fs.mkdirSync(path.join(root, 'docs'), { recursive: true })
    fs.mkdirSync(path.join(root, 'tests'), { recursive: true })
    fs.mkdirSync(path.join(root, 'lib', 'kiosk'), { recursive: true })
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ version: '9.9.9' }))
    fs.writeFileSync(path.join(root, 'pnpm-lock.yaml'), 'lockfileVersion: "9.0"\n')
    fs.writeFileSync(path.join(root, 'next.config.mjs'), '')
    fs.writeFileSync(path.join(root, 'install-kiosk.sh'), '')
    fs.writeFileSync(path.join(root, 'lib', 'kiosk', 'cli.ts'), '// cli\n')
    fs.writeFileSync(path.join(root, '.next', 'BUILD_ID'), 'build')
    fs.writeFileSync(path.join(root, 'docs', 'guide.md'), 'docs')
    fs.writeFileSync(path.join(root, 'tests', 'x.test.ts'), 'test')
    fs.writeFileSync(path.join(root, 'lib.js.map'), '{}')
    git(['add', '.'])
    git(['commit', '-qm', 'fixture'])

    const archive = createReleaseArchive({ root, version: '9.9.9', outDir: out })
    expect(archive.entries).toContain('.next/BUILD_ID')
    expect(archive.entries).toContain('install-kiosk.sh')
    expect(archive.entries.some((entry) => entry.startsWith('docs/'))).toBe(false)
    expect(archive.entries.some((entry) => entry.startsWith('tests/'))).toBe(false)
    expect(archive.entries.some((entry) => entry.endsWith('.map'))).toBe(false)
  })

  it('prunes excluded files from an installed tree', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mural-prune-'))
    fs.mkdirSync(path.join(root, 'docs'), { recursive: true })
    fs.mkdirSync(path.join(root, 'lib'), { recursive: true })
    fs.writeFileSync(path.join(root, 'docs', 'a.md'), 'docs')
    fs.writeFileSync(path.join(root, 'lib', 'a.ts'), 'code')
    const removed = pruneRuntimeExcludes(root)
    expect(removed).toContain('docs')
    expect(fs.existsSync(path.join(root, 'docs', 'a.md'))).toBe(false)
    expect(fs.existsSync(path.join(root, 'lib', 'a.ts'))).toBe(true)
    expect(isDevelopmentOnly('lib/a.ts')).toBe(false)
  })

  it('derives deploy exclusions from the same manifest as release pruning', () => {
    const exclusions = deployExclusions()
    for (const dir of ['docs', 'tests', 'scripts', '.github', '.data', '.superpowers']) {
      expect(exclusions).toContain(dir)
      expect(isDevelopmentOnly(dir)).toBe(true)
    }
    expect(exclusions).toContain('.next')
    expect(exclusions).toContain('node_modules')
    expect(exclusions).toContain('AGENTS.md')
  })

  it('rejects development-only entries during verification', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mural-verify-'))
    const archive = path.join(root, 'bad.tar.gz')
    const src = path.join(root, 'src')
    for (const dir of ['docs', '.next', 'lib/kiosk']) fs.mkdirSync(path.join(src, dir), { recursive: true })
    fs.writeFileSync(path.join(src, 'package.json'), JSON.stringify({ version: '9.9.9' }))
    fs.writeFileSync(path.join(src, 'pnpm-lock.yaml'), 'lockfileVersion: "9.0"\n')
    fs.writeFileSync(path.join(src, 'next.config.mjs'), '')
    fs.writeFileSync(path.join(src, 'install-kiosk.sh'), '')
    fs.writeFileSync(path.join(src, 'lib', 'kiosk', 'cli.ts'), '// cli\n')
    fs.writeFileSync(path.join(src, '.next', 'BUILD_ID'), 'build')
    fs.writeFileSync(path.join(src, 'docs', 'a.md'), 'docs')
    execFileSync('tar', ['-czf', archive, '-C', src, '.'])
    expect(() => verifyReleaseArchive({ path: archive, version: '9.9.9' })).toThrow(/development-only/)
  })

  it('excludes tracked .data, agent dirs and scripts from release archives', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mural-pack-dev-'))
    const out = path.join(root, 'dist')
    const git = (args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'pipe' })
    git(['init', '-q'])
    git(['config', 'user.email', 'test@example.com'])
    git(['config', 'user.name', 'Release Test'])
    for (const dir of ['.next', 'lib/kiosk', '.data/media', '.github/workflows', '.superpowers', 'scripts', 'before-and-after', 'greploop']) {
      fs.mkdirSync(path.join(root, dir), { recursive: true })
    }
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ version: '9.9.9' }))
    fs.writeFileSync(path.join(root, 'pnpm-lock.yaml'), 'lockfileVersion: "9.0"\n')
    fs.writeFileSync(path.join(root, 'next.config.mjs'), '')
    fs.writeFileSync(path.join(root, 'install-kiosk.sh'), '')
    fs.writeFileSync(path.join(root, 'lib', 'kiosk', 'cli.ts'), '// cli\n')
    fs.writeFileSync(path.join(root, '.next', 'BUILD_ID'), 'build')
    fs.writeFileSync(path.join(root, '.data', 'frame-store.json'), '{}')
    fs.writeFileSync(path.join(root, '.data', 'media', 'a.jpg'), 'x')
    fs.writeFileSync(path.join(root, '.github', 'workflows', 'release.yml'), 'x')
    fs.writeFileSync(path.join(root, '.superpowers', 'state.json'), '{}')
    fs.writeFileSync(path.join(root, 'scripts', 'release.ts'), '// x')
    fs.writeFileSync(path.join(root, 'before-and-after', 'SKILL.md'), 'x')
    fs.writeFileSync(path.join(root, 'greploop', 'SKILL.md'), 'x')
    fs.writeFileSync(path.join(root, 'AGENTS.md'), 'x')
    fs.writeFileSync(path.join(root, 'CLAUDE.md'), 'x')
    fs.writeFileSync(path.join(root, 'README.md'), 'x')
    git(['add', '.'])
    git(['commit', '-qm', 'fixture'])

    const archive = createReleaseArchive({ root, version: '9.9.9', outDir: out })
    const forbidden = ['.data', '.github', '.superpowers', 'scripts', 'before-and-after', 'greploop', 'AGENTS.md', 'CLAUDE.md', 'README.md']
    for (const entry of archive.entries) {
      for (const prefix of forbidden) {
        expect(entry === prefix || entry.startsWith(`${prefix}/`), entry).toBe(false)
      }
    }
    expect(() => verifyReleaseArchive({ path: archive.path, version: '9.9.9' })).not.toThrow()
  })
})
