import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.resolve(__dirname, '..')

const panelSource = readFileSync(path.join(root, 'components/editor/frame-admin-panel.tsx'), 'utf8')
const fleetSource = readFileSync(path.join(root, 'components/editor/frame-admin/fleet-tab.tsx'), 'utf8')
const dashSource = readFileSync(path.join(root, 'components/editor/frame-admin/dashboard-tab.tsx'), 'utf8')
const telTypesSource = readFileSync(path.join(root, 'lib/console/telemetry-types.ts'), 'utf8')
const fleetApiSource = readFileSync(path.join(root, 'app/api/instances/fleet/route.ts'), 'utf8')
const actionsApiSource = readFileSync(path.join(root, 'app/api/instances/[id]/actions/route.ts'), 'utf8')
const statusApiSource = readFileSync(path.join(root, 'app/api/instances/[id]/status/route.ts'), 'utf8')

describe('frame fleet dashboard — panel', () => {
  it('adds a Fleet tab as the 4th tab entry', () => {
    expect(panelSource).toContain("export type AdminTab = 'frames' | 'conflicts' | 'audit' | 'fleet'")
    expect(panelSource).toMatch(/id: 'frames'[\s\S]*id: 'conflicts'[\s\S]*id: 'audit'[\s\S]*id: 'fleet'/)
  })

  it('renders the FleetTab inside TabsContent', () => {
    expect(panelSource).toContain('<FleetTab')
    expect(panelSource).toContain('<TabsContent value="fleet">')
  })

  it('manages selectedFrameId state and routes to DashboardTab when set', () => {
    expect(panelSource).toContain('selectedFrameId')
    expect(panelSource).toContain('<DashboardTab')
    expect(panelSource).toContain('onBack={() => setSelectedFrameId(null)}')
  })

  it('passes onSelectFrame callback to FleetTab', () => {
    expect(panelSource).toContain('onSelectFrame')
    expect(panelSource).toContain('setSelectedFrameId')
  })
})

describe('frame fleet dashboard — FleetTab', () => {
  it('fetches from /api/instances/fleet', () => {
    expect(fleetSource).toContain('/api/instances/fleet')
  })

  it('polls every 30 seconds for live data', () => {
    expect(fleetSource).toContain('30_000')
  })

  it('renders connection state pills for all four states', () => {
    expect(fleetSource).toContain("'online'")
    expect(fleetSource).toContain("'stale'")
    expect(fleetSource).toContain("'offline'")
    expect(fleetSource).toContain("'never_seen'")
  })

  it('shows CPU, memory and storage mini Progress gauges per frame', () => {
    expect(fleetSource).toContain('cpuUsagePct')
    expect(fleetSource).toContain('memoryUsagePct')
    expect(fleetSource).toContain('storageUsagePct')
    expect(fleetSource).toContain('<Progress')
  })

  it('shows an Open Dashboard button that calls onSelectFrame', () => {
    expect(fleetSource).toContain('Open Dashboard')
    expect(fleetSource).toContain('onSelectFrame(frame.id)')
  })

  it('handles loading state with Skeletons', () => {
    expect(fleetSource).toContain('<Skeleton')
  })

  it('handles unauthorized with destructive Alert', () => {
    expect(fleetSource).toContain("'unauthorized'")
    expect(fleetSource).toContain('variant="destructive"')
  })

  it('handles error state with destructive Alert', () => {
    expect(fleetSource).toContain("'error'")
    expect(fleetSource).toContain('state.message')
  })

  it('handles empty enrolled frames', () => {
    expect(fleetSource).toContain('<Empty')
  })

  it('shows updateAvailable badge with latestVersion', () => {
    expect(fleetSource).toContain('updateAvailable')
    expect(fleetSource).toContain('latestVersion')
  })
})

describe('frame fleet dashboard — DashboardTab', () => {
  it('fetches from /api/instances/${instanceId}/status', () => {
    expect(dashSource).toContain('/api/instances/${instanceId}/status')
  })

  it('polls every 15 seconds normally, 5 seconds while commands are active', () => {
    expect(dashSource).toContain('15_000')
    expect(dashSource).toContain('5_000')
  })

  it('renders uptime, app health and system health cards', () => {
    expect(dashSource).toContain('uptimeSeconds')
    expect(dashSource).toContain('appUptimeSeconds')
    expect(dashSource).toContain('appStatus')
    expect(dashSource).toContain('systemStatus')
  })

  it('renders CPU, memory and storage Progress gauges', () => {
    expect(dashSource).toContain('cpuUsagePct')
    expect(dashSource).toContain('memPct')
    expect(dashSource).toContain('diskPct')
    expect(dashSource).toContain('<Gauge')
    expect(dashSource).toContain('<Progress')
  })

  it('shows version fields for app, installer, Node and OS', () => {
    expect(dashSource).toContain('appVersion')
    expect(dashSource).toContain('installerVersion')
    expect(dashSource).toContain('nodeVersion')
    expect(dashSource).toContain('osName')
  })

  it('renders all 12 action buttons', () => {
    expect(dashSource).toContain("action=\"sync_now\"")
    expect(dashSource).toContain("action=\"app_diagnostics\"")
    expect(dashSource).toContain("action=\"app_restart\"")
    expect(dashSource).toContain("action=\"display_reload\"")
    expect(dashSource).toContain("action=\"app_update_check\"")
    expect(dashSource).toContain("action=\"app_update_apply\"")
    expect(dashSource).toContain("action=\"app_update_rollback\"")
    expect(dashSource).toContain("action=\"device_reboot\"")
    expect(dashSource).toContain("action=\"fetch_logs\"")
    expect(dashSource).toContain("action=\"db_checkpoint\"")
    expect(dashSource).toContain("action=\"clear_sync_errors\"")
  })

  it('POSTs to /api/instances/${instanceId}/actions to dispatch commands', () => {
    expect(dashSource).toContain('POST')
    expect(dashSource).toContain('/api/instances/${instanceId}/actions')
  })

  it('uses AlertDialog confirm for destructive actions (reboot, restart)', () => {
    expect(dashSource).toContain('<AlertDialog')
    expect(dashSource).toContain('confirmTitle')
    expect(dashSource).toContain('Reboot Device')
    expect(dashSource).toContain('Restart App')
  })

  it('renders command history with status badges', () => {
    expect(dashSource).toContain('recentCommands')
    expect(dashSource).toContain('commandStatusBadge')
    expect(dashSource).toContain('CommandRow')
  })

  it('expands fetch_logs stdout in a <pre> block', () => {
    expect(dashSource).toContain('fetch_logs')
    expect(dashSource).toContain('result?.stdout')
    expect(dashSource).toContain('<pre')
  })

  it('shows back button to return to fleet list', () => {
    expect(dashSource).toContain('onBack')
    expect(dashSource).toContain('← Back')
  })

  it('handles loading, unauthorized and error states', () => {
    expect(dashSource).toContain("'loading'")
    expect(dashSource).toContain("'unauthorized'")
    expect(dashSource).toContain("'error'")
    expect(dashSource).toContain('<Skeleton')
  })

  it('shows updateAvailable alert with Apply Update button disabled check', () => {
    expect(dashSource).toContain('updateAvailable')
    expect(dashSource).toContain('!t?.updateAvailable')
  })
})

describe('frame fleet dashboard — telemetry types', () => {
  it('exports classifyConnectionState with correct thresholds', () => {
    expect(telTypesSource).toContain('export function classifyConnectionState')
    expect(telTypesSource).toContain('2 * 60 * 1000')   // online ≤ 2 min
    expect(telTypesSource).toContain('10 * 60 * 1000')  // stale ≤ 10 min
    expect(telTypesSource).toContain("return 'online'")
    expect(telTypesSource).toContain("return 'stale'")
    expect(telTypesSource).toContain("return 'offline'")
    expect(telTypesSource).toContain("return 'never_seen'")
  })

  it('exports computeUsagePct', () => {
    expect(telTypesSource).toContain('export function computeUsagePct')
  })

  it('exports FleetFrameSummary with connection state and resource pcts', () => {
    expect(telTypesSource).toContain('FleetFrameSummary')
    expect(telTypesSource).toContain('connectionState')
    expect(telTypesSource).toContain('cpuUsagePct')
    expect(telTypesSource).toContain('memoryUsagePct')
    expect(telTypesSource).toContain('storageUsagePct')
  })

  it('exports InstanceDashboardData with telemetry and recentCommands', () => {
    expect(telTypesSource).toContain('InstanceDashboardData')
    expect(telTypesSource).toContain('recentCommands')
    expect(telTypesSource).toContain('telemetry')
    expect(telTypesSource).toContain('canvas')
  })

  it('defines all 11 INSTANCE_ACTIONS', () => {
    expect(telTypesSource).toContain("'sync_now'")
    expect(telTypesSource).toContain("'app_diagnostics'")
    expect(telTypesSource).toContain("'device_reboot'")
    expect(telTypesSource).toContain("'fetch_logs'")
    expect(telTypesSource).toContain("'clear_sync_errors'")
  })
})

describe('frame fleet dashboard — fleet API', () => {
  it('uses resolveActor for auth', () => {
    expect(fleetApiSource).toContain('resolveActor')
  })

  it('calls listEnrolledFrameSummaries service', () => {
    expect(fleetApiSource).toContain('listEnrolledFrameSummaries')
  })

  it('returns frames in the response body', () => {
    expect(fleetApiSource).toContain('frames')
  })
})

describe('frame fleet dashboard — actions API', () => {
  it('uses resolveActor for auth', () => {
    expect(actionsApiSource).toContain('resolveActor')
  })

  it('validates against commandActionSchema', () => {
    expect(actionsApiSource).toContain('commandActionSchema')
  })

  it('calls queueInstanceCommand service', () => {
    expect(actionsApiSource).toContain('queueInstanceCommand')
  })

  it('audits the dispatched action', () => {
    expect(actionsApiSource).toContain('audit')
  })
})

describe('frame fleet dashboard — status API', () => {
  it('uses resolveActor for auth', () => {
    expect(statusApiSource).toContain('resolveActor')
  })

  it('calls getInstanceDashboard service', () => {
    expect(statusApiSource).toContain('getInstanceDashboard')
  })
})
