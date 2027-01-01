import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.resolve(__dirname, '..')
const editor = readFileSync(path.join(root, 'components/editor/editor.tsx'), 'utf8')

describe('local frame dashboard rail entry', () => {
  it('shows a This frame rail entry on single-frame instances', () => {
    expect(editor).toContain("singleFrame ? 'This frame' : 'Frame administration'")
    expect(editor).toContain('activeDrawer === \'frames\'')
    expect(editor).toContain('(canManageFrames || singleFrame)')
  })

  it('mounts the local frame admin panel with its local prop', () => {
    expect(editor).toMatch(/<FrameAdminPanel[\s\S]*?local=\{singleFrame\}[\s\S]*?initialSelectedId=\{frameAdminSelectedId\}/)
  })
})
