import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { seedStorageFixture } from '../../../tests/fixtures/storage'

describe('storage fixture', () => {
  it('seeds representative app, update, backup, and data roots', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mural-fixture-'))
    const fixture = await seedStorageFixture(root)
    expect(fs.existsSync(path.join(fixture.appDir, 'package.json'))).toBe(true)
    expect(fs.existsSync(path.join(fixture.updateRoot, 'staging', '1.0.0'))).toBe(true)
    expect(fs.existsSync(path.join(fixture.dataDir, 'frame.db'))).toBe(true)
    expect(fs.existsSync(path.join(fixture.uploadsDir, 'referenced.png'))).toBe(true)
  })
})
