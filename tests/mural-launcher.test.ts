import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

describe('mural launcher installer', () => {
  it('installs a mural entry point that uses the same CLI runner', () => {
    const script = fs.readFileSync(path.join(process.cwd(), 'install-kiosk.sh'), 'utf8')
    expect(script).toContain('/usr/local/bin/mural')
    expect(script).toContain('MURAL_CLI_ENTRY=1')
    expect(script).toContain('KIOSK_CLI_ENTRY=1')
  })
})
