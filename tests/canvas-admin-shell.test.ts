import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.resolve(__dirname, '..')
const read = (relative: string) => readFileSync(path.join(root, relative), 'utf8')

describe('canvas admin shell', () => {
  it('exposes Layouts, Albums and Status tabs', () => {
    const panel = read('components/editor/canvas-admin/canvas-admin-panel.tsx')
    expect(panel).toContain("id: 'layouts'")
    expect(panel).toContain("id: 'albums'")
    expect(panel).toContain("id: 'status'")
    expect(panel).toContain('<LayoutsTab')
    expect(panel).toContain('<AlbumsTab')
    expect(panel).toContain('<StatusTab')
  })

  it('uses the same line tabs as frame administration so Base UI active state applies', () => {
    const panel = read('components/editor/canvas-admin/canvas-admin-panel.tsx')
    expect(panel).toContain('<TabsList variant="line"')
    expect(panel).toContain('className="flex h-10 w-full shrink-0 items-stretch rounded-none border-b border-border p-0 group-data-horizontal/tabs:h-10"')
    expect(panel).toContain('className="h-full flex-1 rounded-none group-data-horizontal/tabs:after:bottom-[-1px]"')
    expect(panel).not.toContain('data-[state=active]')
  })

  it('keeps the tab bar compact and the layout settings header pinned', () => {
    const panel = read('components/editor/canvas-admin/canvas-admin-panel.tsx')
    const drawer = read('components/editor/editor-drawer.tsx')
    const layoutSettings = read('components/editor/layout-settings.tsx')
    expect(drawer).toContain('flex h-10 shrink-0 items-center justify-between')
    expect(panel).toContain('group-data-horizontal/tabs:h-10')
    expect(drawer).toContain('truncate text-sm font-semibold tracking-tight')
    expect(layoutSettings).toContain('sticky top-0')
    expect(layoutSettings).toContain('Layout settings')
  })

  it('wires deploy release identify and saving into the layouts tab', () => {
    const source = read('components/editor/canvas-admin/layouts-tab.tsx')
    expect(source).toContain('deploy(')
    expect(source).toContain('release(')
    expect(source).toContain('identify(')
    expect(source).toContain('updateLayout(')
    expect(source).toContain('deleteLayout(')
    expect(source).toContain('<ArrangementEditor')
    expect(source).toContain('inCanvas')
  })

  it('adds a console-only rail item to the editor', () => {
    const source = read('components/editor/editor.tsx')
    expect(source).toContain("DrawerId = PanelId | 'canvas' | 'properties'")
    expect(source).toContain("canManageFrames && !singleFrame")
    expect(source).toContain("label: 'Canvas'")
    expect(source).toContain("activeDrawer === 'canvas'")
    expect(source).toContain('<CanvasAdminPanel />')
    expect(source).toContain("'canvas' ? 'Canvas'")
  })
})
