import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.resolve(__dirname, '..')
const panelSource = readFileSync(path.join(root, 'components/editor/frame-admin-panel.tsx'), 'utf8')
const editorSource = readFileSync(path.join(root, 'components/editor/editor.tsx'), 'utf8')
const framesSource = readFileSync(path.join(root, 'components/editor/frame-admin/frames-tab.tsx'), 'utf8')
const conflictsSource = readFileSync(path.join(root, 'components/editor/frame-admin/conflicts-tab.tsx'), 'utf8')
const auditSource = readFileSync(path.join(root, 'components/editor/frame-admin/audit-tab.tsx'), 'utf8')

describe('frame administration panel', () => {
  it('provides three keyboard-operable buttons and mounts only the selected tab', () => {
    expect(panelSource).toContain("export type AdminTab = 'frames' | 'conflicts' | 'audit'")
    expect(panelSource).toMatch(/id: 'frames'[\s\S]*id: 'conflicts'[\s\S]*id: 'audit'/)
    expect(panelSource).toContain('<Tabs')
    expect(panelSource).toContain('<TabsList')
    expect(panelSource).toContain('<TabsTrigger key={tab.id} value={tab.id}')
    expect(panelSource).toContain('onValueChange={(value) => setActiveTab(value as AdminTab)}')
    expect(panelSource).toContain('<TabsContent value="frames"><FramesTab /></TabsContent>')
    expect(panelSource).toContain('<TabsContent value="conflicts"><ConflictsTab /></TabsContent>')
    expect(panelSource).toContain('<TabsContent value="audit"><AuditTab /></TabsContent>')
  })

  it('lets the tab list grow with its 48px triggers so the indicator stays attached', () => {
    expect(panelSource).toContain('className="flex group-data-horizontal/tabs:h-auto w-full shrink-0 rounded-none border-b border-border"')
  })

  it('mounts the panel only while the authorized drawer is active', () => {
    expect(editorSource).toContain(
      "{canManageFrames && activeDrawer === 'frames' && <FrameAdminPanel />}",
    )
  })

  it('uses the protected frame endpoints and validates one-time enrollment results', () => {
    expect(framesSource).toContain("fetch('/api/instances'")
    expect(framesSource).toContain('/rotate')
    expect(framesSource).toContain('kiosk-ctl enroll')
    expect(framesSource).toContain('isInstanceList')
    expect(framesSource).toContain('isEnrollmentResult')
    expect(framesSource).toContain('setIssued(null)')
    expect(framesSource).toContain('unauthorized')
    expect(framesSource).toContain('expired')
  })

  it('uses the conflict endpoint, validates responses, and refreshes after a successful action', () => {
    expect(conflictsSource).toContain("fetch('/api/sync/conflicts'")
    expect(conflictsSource).toContain('/resolve')
    expect(conflictsSource).toContain('isConflictList')
    expect(conflictsSource).toContain('await loadConflicts()')
    expect(conflictsSource).toContain('Discard all rejected')
  })

  it('uses the audit endpoint and validates response rows', () => {
    expect(auditSource).toContain("fetch('/api/audit'")
    expect(auditSource).toContain('isAuditList')
  })

  it('gives each tab explicit loading, empty, request-error, and unauthorized states', () => {
    for (const source of [framesSource, conflictsSource, auditSource]) {
      expect(source).toContain('<Skeleton')
      expect(source).toMatch(/empty|No .*?(frames|conflicts|audit)/i)
      expect(source).toMatch(/request error|Unable to load|Could not load/i)
      expect(source).toMatch(/unauthorized|session has expired|not authorized/i)
    }
  })
})
