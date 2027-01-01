import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.resolve(__dirname, '..')
const styles = readFileSync(path.join(root, 'app/globals.css'), 'utf8')
const controls = readFileSync(path.join(root, 'components/editor/controls.tsx'), 'utf8')
const panelSources = Object.fromEntries(
  ['inspector', 'layout-settings', 'layers-panel', 'layouts-panel', 'library-panel'].map((name) => [
    name,
    readFileSync(path.join(root, `components/editor/${name}.tsx`), 'utf8'),
  ]),
)
const shellSources = Object.fromEntries(
  ['editor', 'editor-drawer', 'top-bar', 'canvas', 'frame-switcher', 'frame-form-dialog', 'console-sidebar', 'preview-overlay'].map((name) => [
    name,
    readFileSync(path.join(root, `components/editor/${name}.tsx`), 'utf8'),
  ]),
)
const contentSources = Object.fromEntries(
  ['albums-panel', 'album-detail', 'fonts-panel', 'schedule-panel', 'notifications-panel', 'experiences-panel'].map((name) => [
    name,
    readFileSync(path.join(root, `components/editor/${name}.tsx`), 'utf8'),
  ]),
)
const adminSources = {
  panel: readFileSync(path.join(root, 'components/editor/frame-admin-panel.tsx'), 'utf8'),
  frames: readFileSync(path.join(root, 'components/editor/frame-admin/frames-tab.tsx'), 'utf8'),
  conflicts: readFileSync(path.join(root, 'components/editor/frame-admin/conflicts-tab.tsx'), 'utf8'),
  audit: readFileSync(path.join(root, 'components/editor/frame-admin/audit-tab.tsx'), 'utf8'),
  consolePanel: readFileSync(path.join(root, 'components/editor/frame-admin/console-panel.tsx'), 'utf8'),
  recentCommands: readFileSync(path.join(root, 'components/editor/frame-admin/recent-commands.tsx'), 'utf8'),
  dashboard: readFileSync(path.join(root, 'components/editor/frame-admin/dashboard-tab.tsx'), 'utf8'),
}

describe('editor visual system', () => {
  it('defines editor-scoped action variants and field focus treatment', () => {
    for (const selector of [
      '.editor-button',
      '.editor-button-primary',
      '.editor-button-secondary',
      '.editor-button-quiet',
      '.editor-button-destructive',
      '.editor-control:focus-visible',
      '.editor-icon-button',
    ]) {
      expect(styles).toContain(selector)
    }
  })

  it('exposes a typed EditorButton that maps onto the shared button primitives', () => {
    expect(controls).toContain("export type EditorButtonVariant = 'primary' | 'secondary' | 'quiet' | 'destructive'")
    expect(controls).toContain('export function EditorButton')
    expect(controls).toContain("import { Button } from '@/components/ui/button'")
    expect(controls).toContain("primary: 'default'")
    expect(controls).toContain("secondary: 'outline'")
    expect(controls).toContain("quiet: 'ghost'")
    expect(controls).toContain("destructive: 'destructive'")
  })

  it('uses shared sections and editor controls throughout the inspector and layout settings', () => {
    const { inspector, 'layout-settings': layoutSettings, 'library-panel': library } = panelSources

    expect(inspector).toContain('<Section title=')
    expect(inspector).toContain("from '@/components/ui/input'")
    expect(layoutSettings).toContain('function SettingsSection')
    expect(layoutSettings).toContain('<SettingsSection title="Frame">')
    expect(layoutSettings).toContain("from '@/components/ui/input'")

    expect(controls).toContain('editor-panel-section')
    expect(controls).toContain("from '@/components/ui/field'")
    expect(controls).toContain("from '@/components/ui/input'")
    expect(controls).toContain("from '@/components/ui/select'")
    expect(controls).toContain("from '@/components/ui/switch'")
    expect(controls).toContain("from '@/components/ui/slider'")
    expect(library).toContain("from '@/components/ui/input-group'")
  })

  it('uses shared action treatments for layer, layout, and library actions', () => {
    const { 'layers-panel': layers, 'layouts-panel': layouts, 'library-panel': library } = panelSources

    expect(layers).toContain('import { IconButton } from')
    expect(layers).toContain('<IconButton label="Move up"')
    expect(layouts).toMatch(/<EditorButton\b(?=[^>]*variant="primary")(?=[^>]*onClick=\{onCreate\})/)
    expect(layouts).toMatch(/<EditorButton\b(?=[^>]*variant="secondary")(?=[^>]*onClick=\{\(\) => fileRef\.current\?\.click\(\)\})/)
    expect(layouts).toContain('<IconButton label={`Duplicate ${layout.name}`}')
    expect(library).toContain('<EditorButton')
  })

  it('uses shared action components for shell text and icon actions', () => {
    const {
      editor,
      'editor-drawer': drawer,
      'top-bar': topBar,
      'frame-switcher': frameSwitcher,
      'frame-form-dialog': frameFormDialog,
      'console-sidebar': consoleSidebar,
      'preview-overlay': preview,
      canvas,
    } = shellSources
    const layoutSettings = panelSources['layout-settings']

    expect(consoleSidebar).toContain('import { IconButton } from')
    expect(consoleSidebar).toContain('<IconButton')
    expect(editor).toContain('<EditorDrawer')
    expect(drawer).toContain('<IconButton label={`Close ${title} panel`} onClick={onClose}>')
    expect(editor).toContain("id: 'widgets'")

    expect(topBar).toContain('aria-label="Preview layout"')
    expect(topBar).toContain('onClick={onPreview}')
    expect(canvas).toMatch(/<EditorButton\s+type="button"\s+aria-label="Night preview"\s+aria-pressed=\{nightPreview\}\s+variant="quiet"\s+onClick=\{onToggleNight\}\s+className=/)
    expect(topBar).toMatch(/<EditorButton\s+type="button"\s+variant="primary"\s+onClick=\{onSave\}[\s\S]*?className=/)
    expect(layoutSettings).toContain('<IconButton label="Export layout JSON" onClick={onExport}')
    expect(layoutSettings).toContain('<IconButton label="Undo (⌘Z)"')
    expect(layoutSettings).toContain('<IconButton label="Redo (⇧⌘Z)"')

    expect(frameSwitcher).toMatch(/<FrameFormDialog[\s\S]*?onSave=\{\(\) => void saveFrame\(\)\}/)
    expect(frameSwitcher.match(/<EditorButton\b/g)).toHaveLength(1)
    expect(frameFormDialog).toContain('<EditorButton type="button" variant="quiet"')
    expect(frameFormDialog).toMatch(/<EditorButton type="button" variant="quiet"[\s\S]*?Cancel/)
    expect(frameFormDialog).toMatch(/<EditorButton type="submit" variant="primary"[\s\S]*?Save changes/)
    expect(frameSwitcher).toContain('aria-label={`Edit ${frame.name}`}')
    expect(frameSwitcher).toContain('aria-label={`Remove ${frame.name}`}')
    expect(frameSwitcher).toContain('onClick={() => removeFrame(frame)}')
    expect(frameSwitcher).toContain("from '@/components/ui/popover'")

    expect(preview).toMatch(/<EditorButton\s+type="button"\s+variant="secondary"\s+autoFocus\s+onClick=\{onClose\}\s+className=/)
  })

  it('keeps shell action callbacks and canvas interactions wired', () => {
    const { editor, 'top-bar': topBar, 'console-sidebar': consoleSidebar, canvas } = shellSources
    const layoutSettings = panelSources['layout-settings']

    for (const handler of ['onPreview', 'onSave']) {
      expect(topBar).toContain(`onClick={${handler}}`)
    }
    expect(layoutSettings).toContain('onClick={onExport}')
    expect(canvas).toContain('onClick={onToggleNight}')
    expect(editor).toContain('<ConsoleSidebar')
    expect(editor).toContain('onSelect={selectSidebarItem}')
    expect(editor).toContain("toggleDrawer(id as DrawerId, trigger)")
    expect(editor).toContain("setFrameAdminInitialView('dashboard')")
    expect(consoleSidebar).toContain('onClick={(event) => onSelect(id, event.currentTarget)}')

    expect(canvas).toContain('onDrop(JSON.parse(raw) as DropPayload, pointFromEvent(e.clientX, e.clientY))')
    expect(canvas).toContain('onPointerDown={() => editor.select([])}')
    expect(canvas).toContain('editor.select(next)')
    expect(canvas).toContain('onPointerDown={(e) => onWidgetPointerDown(e, widget)}')
    expect(editor).toContain('onDrop={addItem}')
    expect(canvas).toContain('onChange={onOverlayChange}')
  })

  it('uses shared actions, fields, and section spacing in content panels', () => {
    const { 'albums-panel': albums, 'album-detail': albumDetail, 'fonts-panel': fonts, 'schedule-panel': schedule, 'notifications-panel': notifications, 'experiences-panel': experiences } = contentSources

    for (const source of Object.values(contentSources)) {
      expect(source).toContain('<EditorButton')
    }

    for (const source of [albumDetail, fonts, schedule, experiences]) {
      expect(source).toContain("from '@/components/ui/input'")
    }

    for (const source of [albums, albumDetail, fonts, schedule, experiences, notifications]) {
      expect(source).toContain('<Section')
    }

    expect(albums).toContain("variant={choosing ? 'quiet' : 'primary'}")
    expect(albums).toContain('variant="secondary"')
    expect(albumDetail).toContain('variant="destructive"')
    expect(fonts).toContain('variant="primary"')
    expect(schedule).toContain("buttonVariants({ variant: 'outline'")
    expect(notifications).toContain('variant="destructive"')
    expect(experiences).toContain('variant="primary"')
  })

  it('preserves existing submit, cancel, delete, reset, and save callbacks', () => {
    const { 'albums-panel': albums, 'album-detail': albumDetail, 'fonts-panel': fonts, 'schedule-panel': schedule, 'notifications-panel': notifications, 'experiences-panel': experiences } = contentSources

    expect(albums).toContain('onCreate(theme)')
    expect(albums).toContain('setChoosing(false)')
    expect(albums).toContain('onDelete(open)')
    expect(albumDetail).toContain('onClick={onBack}')
    expect(albumDetail).toContain('onClick={onDelete}')
    expect(albumDetail).toContain('onUpdate(album.id')

    expect(fonts).toContain('onSubmit={submit}')
    expect(fonts).toContain('await onAdd(family.trim())')
    expect(fonts).toContain('onRemove(f)')
    expect(schedule).toContain('onSave(next)')
    expect(experiences).toContain('onSave(next)')

    expect(notifications).toContain('onClick={() => setHistory([])}')
    expect(notifications).toContain('setHistory(createDemoNotifications())')
    expect(notifications).toContain('onClick={sendToLiveFrame}')
  })

  it('uses the shared console panel, controls, actions, and semantic feedback in administration views', () => {
    const { panel, frames, conflicts, audit, consolePanel, recentCommands, dashboard } = adminSources

    expect(panel).not.toContain('<Tabs')
    expect(panel).toContain('<FrameAdminDashboard')
    expect(panel).toContain('onOpenView={setView}')
    expect(panel).toContain("view === 'frames' && <FramesTab />")
    expect(panel).toContain("view === 'conflicts' && <ConflictsTab />")
    expect(panel).toContain("view === 'audit' && <AuditTab />")

    // The fleet dashboard and the administration sub-views share one panel shell and header scale.
    expect(consolePanel).toContain('rounded-lg border border-border bg-card')
    expect(consolePanel).toContain('border-b border-border px-4 py-3')
    expect(consolePanel).toContain('text-sm font-semibold text-foreground')
    expect(recentCommands).toContain('<ConsolePanel')
    expect(dashboard).toContain('p-4 lg:p-5')
    expect(panel).toContain('p-4 lg:p-5')
    expect(panel).toContain('text-lg font-semibold tracking-tight')
    expect(panel).toContain('font-mono text-[11px]')

    for (const source of [frames, conflicts, audit]) {
      expect(source).toContain('<ConsolePanel')
      expect(source).toContain("from './console-panel'")
      expect(source).toContain('role="status"')
      expect(source).toContain('text-muted-foreground')
      expect(source).toContain('<Alert')
      expect(source).toContain('<Skeleton')
      expect(source).not.toContain('rounded-xl')
      expect(source).not.toContain('<Card')
      expect(source).not.toMatch(/emerald-|amber-/)
    }

    expect(frames).toContain('<EditorButton')
    expect(frames).toContain('variant="primary"')
    expect(frames).toContain('variant="secondary"')
    expect(frames).toContain("from '@/components/ui/alert'")
    expect(conflicts).toContain('<EditorButton')
    expect(conflicts).toContain('variant="secondary"')
    expect(conflicts).toContain('variant="destructive"')
  })

  it('keeps administration views and workflows connected to their existing handlers', () => {
    const { panel, frames, conflicts, audit } = adminSources

    expect(panel).toContain("initialView = 'dashboard'")
    expect(panel).toContain('const [view, setView] = useState<FrameAdminView>(initialView)')
    expect(panel).toContain("onClick={() => setView('dashboard')}")
    expect(panel).toContain("view === 'frames' && <FramesTab />")
    expect(panel).toContain("view === 'conflicts' && <ConflictsTab />")
    expect(panel).toContain("view === 'audit' && <AuditTab />")

    expect(frames).toContain('onClick={() => void issueCode()}')
    expect(frames).toContain('onClick={() => void issueCode(instance.id)}')
    expect(frames).toContain('setIssued(null)')
    expect(frames).toContain('issued.enrollmentCode')
    expect(frames).toContain('issued.expiresAt')

    expect(conflicts).toContain("onClick={() => void resolveConflict(conflict, 'remote')}")
    expect(conflicts).toContain("onClick={() => void resolveConflict(conflict, 'local')}")
    expect(conflicts).toContain("onClick={() => void resolveConflict(conflict, 'discard')}")
    expect(conflicts).toContain("conflict.status === 'open'")
    expect(audit).toContain("fetch('/api/audit'")
  })
})
