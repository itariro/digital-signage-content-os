import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { loadInstalledEnvironment } from '../environment'

describe('loadInstalledEnvironment', () => {
  it('fills unset keys from simple KEY=VALUE lines and defaults the data directory', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mural-env-'))
    const file = path.join(root, 'frame.env')
    fs.writeFileSync(file, [
      '# managed frame environment',
      '',
      'FRAME_DATA_DIR="/var/lib/dscos/data"',
      "FRAME_DB_PATH='/var/lib/dscos/data/frame.db'",
      'FRAME_MODE=instance',
      'MALFORMED',
      ' =no-key',
      'BAD KEY=ignored',
    ].join('\n'))
    try {
      const overridden = { FRAME_DATA_DIR: '/explicit/data' }
      loadInstalledEnvironment(overridden, file)
      expect(overridden).toEqual({
        FRAME_DATA_DIR: '/explicit/data',
        FRAME_DB_PATH: '/var/lib/dscos/data/frame.db',
        FRAME_MODE: 'instance',
      })

      const filled: Record<string, string | undefined> = {}
      loadInstalledEnvironment(filled, file)
      expect(filled.FRAME_DATA_DIR).toBe('/var/lib/dscos/data')
      expect(filled.FRAME_DB_PATH).toBe('/var/lib/dscos/data/frame.db')

      const withoutFile: Record<string, string | undefined> = {}
      loadInstalledEnvironment(withoutFile, path.join(root, 'missing.env'))
      expect(withoutFile.FRAME_DATA_DIR).toBe('/var/lib/dscos/data')
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })
})
