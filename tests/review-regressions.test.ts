import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.resolve(__dirname, '..')
const read = (file: string) => readFileSync(path.join(root, file), 'utf8')

describe('review regressions', () => {
  it('routes all frame display pages through auth and cookies without page-load presence writes', () => {
    for (const file of [
      'app/frame/page.tsx',
      'app/frame/home/page.tsx',
      'app/frame/[frameId]/page.tsx',
    ]) {
      const source = read(file)
      expect(source).toContain('verifyDisplayPageAccess')
      expect(source).toContain('displaySessionCookieName')
      expect(source).not.toContain('recordDisplayPresence')
      expect(source).not.toContain('displayKey')
    }
    const dynamic = read('app/frame/[frameId]/page.tsx')
    expect(dynamic).toContain('displaySetupFromQuery')
    expect(dynamic).toContain('/api/display/session?frame=')
    const display = read('components/frame/frame-display.tsx')
    expect(display).not.toContain('keyQuery')
    expect(display).not.toContain('displayKey')
    const session = read('app/api/display/session/route.ts')
    expect(session).toContain('consumeDisplaySetupToken')
    expect(session).toContain('httpOnly: true')
    expect(session).toContain('secure: process.env.NODE_ENV')
  })

  it('opens workspace frame administration from a panel=frames request and keeps it reachable', () => {
    const editor = read('components/editor/editor.tsx')
    expect(editor).toContain("canManageFrames && initialPanel === 'frames' ? 'frames' : null")
    expect(editor).toContain("initialPanel === 'frames' ? 'frames' : 'dashboard'")
    expect(editor).toContain('initialView={frameAdminInitialView}')
    const workspace = read('components/editor/console-frame-workspace.tsx')
    expect(workspace).toContain('onOpenFrameAdmin')
    expect(workspace).toContain("onEnrollPhysical={() => onOpenFrameAdmin?.(undefined, 'frames')}")
    expect(workspace).toContain('frameType(target) === \'physical\' ? target.id : undefined')
    const panel = read('components/editor/frame-admin-panel.tsx')
    expect(panel).toContain('initialView')
  })

  it('does not silently select another enrolled device for a controlled missing id', () => {
    const dashboard = read('components/editor/frame-admin/frame-admin-dashboard.tsx')
    expect(dashboard).toContain('if (controlledSelection && selectedId) return')
  })

  it('propagates schedule save failures back to the panel', () => {
    const editor = read('components/editor/editor.tsx')
    expect(editor).toContain("await call('/api/schedule', 'PUT', schedule)")
    expect(editor).not.toMatch(/async function saveSchedule\(schedule: FrameSchedule\) \{\s*try \{/)
    expect(editor).toContain("frames={directoryFrames ?? []}")
    expect(editor).toContain('localDirectoryFrame?.hostTimezone')
    expect(editor).toContain('output={effectiveOutput ?? localDirectoryFrame?.output ?? null}')
  })

  it('uses server frame timezones and row layout labels in the schedule timeline', () => {
    const api = read('app/api/frames/route.ts')
    expect(api).toContain('timezone: resolveStoreTimezone(normalized, hostTimezone)')
    expect(api).toContain('hostTimezone')
    expect(api).toContain('resolveGridCells(config, config.slots.length)')
    const workspace = read('components/editor/console-frame-workspace.tsx')
    expect(workspace).toContain('timezone={selected.hostTimezone ?? undefined}')
    expect(workspace).not.toContain('DateTimeFormat().resolvedOptions().timeZone')
    const panel = read('components/editor/schedule-panel.tsx')
    expect(panel).toContain('const rowTimezone = row.timezone')
    expect(panel).toContain('row.layouts.find((entry) => entry.id === rule.layoutId)')
    expect(panel).toContain('piece.continuesFromPrevious ? (weekday + 6) % 7 : weekday')
    expect(panel).toContain('authorized setup')
    expect(panel).toContain('frameGenerationRef')
    expect(panel).toContain('ownSaveSnapshotsRef')
    expect(panel).toContain('enqueueSave(pending.save, pending.next)')
  })

  it('buckets report limits per frame and keeps an aggregate wall allowance', () => {
    const report = read('app/api/canvas/report/route.ts')
    expect(report).toContain('canvas-report:frame:${frameId}:${caller}')
    expect(report).toContain('canvas-report:aggregate:${caller}')
    expect(report).toContain('64 * 60')
  })

  it('includes document-backed frames in the arranger palette', () => {
    const library = read('app/api/canvas/library/route.ts')
    expect(library).toContain('frameDocuments')
    expect(library).toContain('virtualFrames')
    expect(library).toContain('presenceByFrame')
  })

  it('requires explicit kiosk capabilities and marks the old foundation note complete', () => {
    const service = read('lib/canvas/service.ts')
    expect(service).toContain('CAPABILITY_CANVAS_64')
    expect(service).toContain('getFrameKind')
    expect(service).toContain("kind === 'revoked' ? 'revoked' : 'unknown'")
    expect(service).toContain('cancelling && member?.reason === \'virtual-not-present\'')
    const schedule = read('lib/schedule-capability.ts')
    expect(schedule).toContain('CAPABILITY_SCHEDULE_DATES')
    expect(schedule).toContain('if (enrolled.length === 0) return null')
    const docs = read('docs/ui-fixes-0101/phase-3-and-5-foundation.md')
    expect(docs).not.toContain('The current service explicitly rejects non-enrolled frame IDs')
    expect(docs).toContain('Phase 5 integration completed')
  })
})
