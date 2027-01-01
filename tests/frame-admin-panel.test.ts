import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.resolve(__dirname, '..')
const read = (file: string) => readFileSync(path.join(root, file), 'utf8')
const panelSource = read('components/editor/frame-admin-panel.tsx')
const editorSource = read('components/editor/editor.tsx')
const dashboardSource = read('components/editor/frame-admin/frame-admin-dashboard.tsx')
const sidebarSource = read('components/editor/frame-admin/frame-fleet-sidebar.tsx')
const frameDashboardSource = read('components/editor/frame-admin/dashboard-tab.tsx')
const toolbarSource = read('components/editor/frame-admin/frame-command-toolbar.tsx')
const commandsSource = read('components/editor/frame-admin/recent-commands.tsx')
const metadataSource = read('components/editor/frame-admin/technical-metadata.tsx')
const overviewSource = read('components/editor/frame-admin/system-overview.tsx')
const hardwareSource = read('components/editor/frame-admin/hardware-metrics.tsx')
const useFleetSource = read('components/editor/frame-admin/use-fleet.ts')
const framesSource = read('components/editor/frame-admin/frames-tab.tsx')
const conflictsSource = read('components/editor/frame-admin/conflicts-tab.tsx')
const auditSource = read('components/editor/frame-admin/audit-tab.tsx')
const styles = read('app/globals.css')

describe('frame administration panel', () => {
  it('replaces the tab interface with the unified fleet dashboard and keeps admin views reachable', () => {
    expect(panelSource).toContain("export type { FrameAdminView } from './frame-admin/views'")
    expect(panelSource).not.toContain('<Tabs')
    expect(panelSource).toContain("initialView = 'dashboard'")
    expect(panelSource).toContain('const [view, setView] = useState<FrameAdminView>(initialView)')
    expect(panelSource).toContain('<FrameAdminDashboard')
    expect(panelSource).toContain('selectedId={selectedFrameId}')
    expect(panelSource).toContain('onSelectFrame={setSelectedFrameId}')
    expect(panelSource).toContain('onOpenView={setView}')
    expect(panelSource).toContain("view === 'frames' && <FramesTab />")
    expect(panelSource).toContain("view === 'conflicts' && <ConflictsTab />")
    expect(panelSource).toContain("view === 'audit' && <AuditTab />")
    expect(panelSource).toContain("onClick={() => setView('dashboard')}")
  })

  it('mounts the panel only while the authorized drawer is active and gives it a wide resizable drawer', () => {
    expect(editorSource).toMatch(
      /\{activeDrawer === 'frames' && \(canManageFrames \|\| singleFrame\) && \(\s*<FrameAdminPanel[\s\S]*?local=\{singleFrame\}/,
    )
    expect(editorSource).not.toContain('frame-console')
    expect(editorSource).toMatch(/frames: \{ size: 'full', minWidth: 720, maxWidth: '100%', resizable: true \}/)
  })

  it('follows the console light/dark display mode instead of forcing a dark palette', () => {
    expect(styles).not.toContain('.frame-console')
    expect(styles).not.toContain('--console-')
    expect(styles).toContain('--color-sidebar: var(--sidebar)')
    expect(styles).toMatch(/\.dark\s*\{[^}]*--background:/)
    for (const source of [panelSource, dashboardSource, sidebarSource, toolbarSource, commandsSource]) {
      expect(source).not.toContain('frame-console')
    }
    expect(sidebarSource).toContain('bg-sidebar')
    expect(sidebarSource).not.toContain('bg-console-sidebar')
  })

  it('builds the enrolled-frame sidebar from real fleet data with filters and selection', () => {
    expect(useFleetSource).toContain("fetch('/api/instances/fleet'")
    expect(useFleetSource).toContain('isFleetList')
    expect(sidebarSource).toContain('aria-label="Enrolled frames"')
    expect(sidebarSource).toContain("id: 'all'")
    expect(sidebarSource).toContain("id: 'online'")
    expect(sidebarSource).toContain("id: 'offline'")
    expect(sidebarSource).toContain('aria-pressed={active}')
    expect(sidebarSource).toContain("aria-current={selected ? 'true' : undefined}")
    expect(sidebarSource).toContain('onSelect(frame.id)')
    expect(sidebarSource).toContain('No {filter === \'online\' ? \'online\' : \'offline\'} frames right now.')
    expect(sidebarSource).toContain('Last seen')
    expect(sidebarSource).toContain('formatUptime(frame.uptimeSeconds)')
    expect(dashboardSource).toContain("frame.connectionState === 'online'")
    expect(dashboardSource).toContain('<FrameFleetSidebar')
    expect(dashboardSource).toContain("onOpenView('conflicts')")
    expect(dashboardSource).toContain('No enrolled frames yet')
  })

  it('loads the selected frame from the existing status endpoint and keeps the polling cadence', () => {
    expect(frameDashboardSource).toContain('/api/instances/${instanceId}/status`')
    expect(frameDashboardSource).toContain('dashboardPollDelayMs')
    expect(frameDashboardSource).toContain('isDashboardData')
    expect(frameDashboardSource).toContain('<FrameDashboardHeader')
    expect(frameDashboardSource).toContain('<SyncIssueBanner')
    expect(frameDashboardSource).toContain('<SystemOverview')
    expect(frameDashboardSource).toContain('<HardwareMetrics')
    expect(frameDashboardSource).toContain('<FrameCommandToolbar')
    expect(frameDashboardSource).toContain('<RecentCommands')
    expect(frameDashboardSource).toContain('<TechnicalMetadata data={data} />')
    expect(frameDashboardSource).toContain('onResolveConflicts')
    expect(frameDashboardSource).toContain('No telemetry received yet.')
  })

  it('shows system overview cards and hardware metrics from telemetry', () => {
    for (const label of ['System Uptime', 'App Uptime', 'App Health', 'System Health', 'Sync Status']) {
      expect(overviewSource).toContain(label)
    }
    expect(overviewSource).toContain('Resolve Conflicts')
    expect(overviewSource).toContain('Clear Sync Errors')
    expect(hardwareSource).toContain('CPU')
    expect(hardwareSource).toContain('Memory')
    expect(hardwareSource).toContain('Storage')
    expect(hardwareSource).toContain('loadAvg1m')
    expect(hardwareSource).toContain('memoryUsedBytes')
    expect(hardwareSource).toContain('storageFreeBytes')
    expect(hardwareSource).toContain('<Sparkline')
  })

  it('exposes every command through the existing actions endpoint with confirmations and deduping', () => {
    expect(frameDashboardSource).toContain('/api/instances/${instanceId}/actions`')
    expect(frameDashboardSource).toContain('JSON.stringify({ action, payload })')
    expect(frameDashboardSource).toContain('/cancel`')
    for (const action of [
      'sync_now',
      'app_diagnostics',
      'app_restart',
      'app_update_check',
      'app_update_apply',
      'app_update_rollback',
      'device_reboot',
      'display_reload',
      'db_checkpoint',
      'clear_sync_errors',
      'fetch_logs',
    ]) {
      expect(toolbarSource).toContain(`'${action}'`)
    }
    expect(toolbarSource).toContain('Restart the app?')
    expect(toolbarSource).toContain('Reboot the device?')
    expect(toolbarSource).toContain('Apply the available update?')
    expect(toolbarSource).toContain('Roll back the update?')
    expect(toolbarSource).toContain('activeActions.has(action)')
    expect(toolbarSource).toContain('<AlertDialog')
    expect(toolbarSource).toContain('Confirm')
  })

  it('renders command history and technical metadata from real frame data', () => {
    expect(commandsSource).toContain('Recent Commands')
    expect(commandsSource).toContain('History of executed actions and system updates')
    for (const column of ['Command', 'Details', 'Status', 'Timestamp', 'Action']) {
      expect(commandsSource).toContain(column)
    }
    expect(commandsSource).toContain('Cancel command')
    expect(commandsSource).toContain('No commands dispatched yet.')
    expect(metadataSource).toContain('Technical Metadata')
    expect(metadataSource).toContain('dependencies')
    expect(metadataSource).toContain('KNOWN_DETAIL_KEYS')
    expect(metadataSource).toContain('<Collapsible')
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

  it('gives each admin view explicit loading, empty, request-error, and unauthorized states', () => {
    for (const source of [framesSource, conflictsSource, auditSource]) {
      expect(source).toContain('<Skeleton')
      expect(source).toMatch(/empty|No .*?(frames|conflicts|audit)/i)
      expect(source).toMatch(/request error|Unable to load|Could not load/i)
      expect(source).toMatch(/unauthorized|session has expired|not authorized/i)
    }
    expect(useFleetSource).toContain("status: 'unauthorized'")
    expect(useFleetSource).toContain("status: 'error'")
    expect(sidebarSource).toContain('No enrolled frames yet.')
    expect(overviewSource).toContain('No telemetry')
  })
})
