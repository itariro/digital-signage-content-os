import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pruneRuntimeExcludes } from '../runtime-manifest'

describe('pruneRuntimeExcludes', () => {
  let root: string

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'mural-runtime-manifest-'))
  })

  afterEach(() => {
    if (root) fs.rmSync(root, { recursive: true, force: true })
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
})
