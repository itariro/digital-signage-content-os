import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.resolve(__dirname, '..')
const editorSource = readFileSync(path.join(root, 'components/editor/editor.tsx'), 'utf8')
const drawerSource = readFileSync(path.join(root, 'components/editor/editor-drawer.tsx'), 'utf8')
const librarySource = readFileSync(path.join(root, 'components/editor/library-panel.tsx'), 'utf8')
const topBarSource = readFileSync(path.join(root, 'components/editor/top-bar.tsx'), 'utf8')
const sidebarSource = readFileSync(path.join(root, 'components/editor/console-sidebar.tsx'), 'utf8')

describe('editor navigation shell', () => {
  it('retains all editor sections and adds a Widgets rail item', () => {
    for (const id of ['widgets', 'frames', 'layers', 'layouts', 'albums', 'fonts', 'schedule', 'notifications', 'experiences']) {
      expect(editorSource).toContain(`'${id}'`)
    }
  })

  it('renders the workspace inside the shared app shell', () => {
    expect(editorSource).not.toMatch(/if \(showWorkspace\) \{\s*return/)
    expect(editorSource).toContain('<ConsoleSidebar')
    expect(editorSource).toContain('workspaceMode={showWorkspace}')
    expect(topBarSource).toContain('workspaceMode?: boolean')
    expect(topBarSource).toContain('{!workspaceMode && (')
    expect(editorSource).toContain('onOpenFrameAdmin')
  })

  it('renders the Frames rail entry for users who can manage frames or the local frame', () => {
    expect(editorSource).toContain('(canManageFrames || singleFrame)')
    expect(editorSource).toContain("singleFrame ? 'This frame' : 'Frame administration'")
    expect(editorSource).toContain("id: 'frames'")
    expect(sidebarSource).toContain("aria-controls={current ? undefined : 'editor-drawer'}")
  })

  it('mounts the existing library and connects it to the existing add path', () => {
    expect(editorSource).toContain('<LibraryPanel')
    expect(editorSource).toContain('addItem(payload)')
    expect(editorSource).toContain('closeDrawer()')
    expect(editorSource).toContain('onDeletePreset={deletePreset}')
  })

  it('exposes an overlay state and Escape dismissal', () => {
    expect(sidebarSource).toContain('aria-expanded')
    expect(editorSource).toContain('Escape')
    expect(editorSource).toContain("if (e.key !== 'Escape' || e.defaultPrevented) return")
    expect(editorSource).toContain('data-preview-overlay')
    expect(drawerSource).toContain('role="dialog"')
    expect(editorSource).toContain('<EditorDrawer')
  })

  it('routes every panel through the reusable EditorDrawer with per-drawer sizing', () => {
    expect(editorSource).toContain('config={activeDrawer ? DRAWER_CONFIGS[activeDrawer] : undefined}')
    expect(editorSource).toMatch(/widgets: \{ size: 'custom', width: 288, minWidth: 240, maxWidth: 420, resizable: true \}/)
    expect(editorSource).toMatch(/frames: \{ size: 'full', minWidth: 720, maxWidth: '100%', resizable: true \}/)
    expect(editorSource).toMatch(/canvas: \{ size: 'extra-large', minWidth: 480, maxWidth: '100%', resizable: true \}/)
    expect(editorSource).toMatch(/layouts: \{ size: 'medium', minWidth: 360, resizable: true \}/)
    expect(editorSource).toMatch(/layers: \{ size: 'compact', minWidth: 320, resizable: true \}/)
  })

  it('keeps the canvas, inspector, and existing editor panels mounted', () => {
    expect(editorSource).not.toContain('<WidgetToolbar')
    expect(editorSource).toContain('<Inspector')
    expect(editorSource).toContain('<Canvas')
    expect(editorSource).toContain('lg:w-86')
    expect(editorSource).toContain("{activeDrawer === 'layers' && <LayersPanel")
    expect(editorSource).toContain("{activeDrawer === 'layouts' && (")
    expect(editorSource).toContain("{activeDrawer === 'albums' && <AlbumsPanel")
    expect(editorSource).toContain("{activeDrawer === 'fonts' && <FontsPanel")
    expect(editorSource).toContain("{activeDrawer === 'schedule' && <SchedulePanel")
    expect(editorSource).toContain("{activeDrawer === 'experiences' && <ExperiencesPanel")
    expect(editorSource).toContain("{activeDrawer === 'notifications' && <NotificationsPanel")
  })

  it('mounts administration only for an authorized user or the local frame with its drawer active', () => {
    expect(editorSource).toMatch(
      /\{activeDrawer === 'frames' && \(canManageFrames \|\| singleFrame\) && \(\s*<FrameAdminPanel[\s\S]*?local=\{singleFrame\}[\s\S]*?initialSelectedId=\{frameAdminSelectedId\}/,
    )
  })

  it('provides a narrow-screen Properties control', () => {
    expect(editorSource).toContain('Properties')
    expect(editorSource).toMatch(/lg:hidden/)
  })

  it('remembers the trigger when a panel opens from within the inspector', () => {
    expect(editorSource).toContain('if (activeDrawer === null) {')
    expect(editorSource).toContain('const trigger = document.activeElement')
    expect(editorSource).toContain('drawerTriggers.current.set(id, trigger)')
  })

  it('keeps widget-library click and drag completion connected to close behavior', () => {
    expect(librarySource).toContain('onAdd')
    expect(librarySource).toContain('onClose')
    expect(librarySource).toContain('onDragEnd')
    expect(librarySource).toContain('dropEffect')
  })
})
