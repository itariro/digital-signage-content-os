import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.resolve(__dirname, '..')
const read = (relative: string) => readFileSync(path.join(root, relative), 'utf8')

const sources = {
  panel: read('components/editor/canvas-admin/canvas-admin-panel.tsx'),
  layouts: read('components/editor/canvas-admin/layouts-tab.tsx'),
  albums: read('components/editor/canvas-admin/albums-tab.tsx'),
  sidebar: read('components/editor/canvas-admin/canvas-sidebar.tsx'),
  arrangement: read('components/editor/canvas-admin/arrangement-editor.tsx'),
  extras: read('components/editor/canvas-admin/canvas-extras-panel.tsx'),
  albumEditor: read('components/editor/canvas-admin/album-editor.tsx'),
  options: read('components/editor/canvas-admin/canvas-album-options.tsx'),
  picker: read('components/editor/canvas-admin/template-picker.tsx'),
  status: read('components/editor/canvas-admin/status-tab.tsx'),
}

describe('canvas admin console design', () => {
  it('uses the shared console panel shell across every canvas surface', () => {
    for (const key of ['layouts', 'arrangement', 'extras', 'albumEditor', 'options', 'picker', 'status'] as const) {
      expect(sources[key], key).toContain('<ConsolePanel')
      expect(sources[key], key).toContain("from '../frame-admin/console-panel'")
    }
  })

  it('uses semantic status badges, alerts, skeletons and tokens instead of ad-hoc colours', () => {
    for (const key of ['layouts', 'albums', 'arrangement', 'albumEditor', 'status'] as const) {
      expect(sources[key], key).toContain('<StatusBadge')
      expect(sources[key], key).toContain("from '../frame-admin/status-badge'")
    }
    expect(sources.status).toContain("from '@/components/ui/alert'")
    expect(sources.status).toContain("from '@/components/ui/skeleton'")
    expect(sources.status).toContain('role="status"')
    expect(sources.layouts).not.toContain('<Alert')
    for (const source of Object.values(sources)) {
      expect(source).not.toMatch(/emerald-|amber-/)
      expect(source).not.toContain('rounded-xl')
      expect(source).not.toContain('<Card')
    }
  })

  it('presents layouts and albums in a sidebar split from the selected editor by a vertical rule', () => {
    for (const source of [sources.layouts, sources.albums]) {
      expect(source).toContain('<CanvasSidebarLayout')
      expect(source).toContain('<CanvasSidebar')
      expect(source).toContain('<CanvasDetail')
      expect(source).not.toContain('grid-cols-[minmax(220px,260px)')
    }

    // The list lives in a sidebar whose right border runs the full height of the panel.
    expect(sources.sidebar).toContain('aria-label={title}')
    expect(sources.sidebar).toContain('bg-sidebar')
    expect(sources.sidebar).toContain('@3xl:h-full')
    expect(sources.sidebar).toContain('@3xl:border-r')
    expect(sources.sidebar).toContain('overflow-y-auto')
    expect(sources.sidebar).toContain('aria-current={selected ? \'true\' : undefined}')
    expect(sources.sidebar).toContain('@container')
    expect(sources.sidebar).not.toContain('rounded-lg border border-border bg-card')

    expect(sources.layouts).toContain('title="Video walls"')
    expect(sources.layouts).toContain('No canvas layouts yet')
    expect(sources.layouts).toContain('Select a canvas layout')
    expect(sources.albums).toContain('title="Canvas albums"')
    expect(sources.albums).toContain('No canvas albums yet')
    expect(sources.albums).toContain('Select a canvas album')
  })

  it('gives layouts and albums the full drawer height so the sidebar rule reaches top to bottom', () => {
    expect(sources.panel).toContain('h-full min-h-0')
    expect(sources.panel).toContain('min-h-0 flex-1')
    expect(sources.sidebar).toContain('<div className="@container flex min-h-0 flex-1 flex-col">')
    expect(sources.sidebar).toContain('<div className="flex min-h-0 flex-1 flex-col @3xl:flex-row">')
    expect(sources.sidebar).not.toContain('lg:flex-row')
  })

  it('switches the pane split on the drawer width and keeps a usable stacked sidebar', () => {
    expect(sources.sidebar).toContain('max-h-[max(45%,12rem)]')
    expect(sources.sidebar).toContain('@3xl:h-full')
    expect(sources.sidebar).toContain('@3xl:max-h-none')
    expect(sources.sidebar).toContain('@3xl:w-72')
    expect(sources.sidebar).toContain('@3xl:border-b-0')
    expect(sources.sidebar).toContain('@3xl:border-r')
    expect(sources.sidebar).toContain('@4xl:w-80')
    expect(sources.sidebar).toContain('@xl:p-5')
  })

  it('groups deployment actions separately from the arrangement editor', () => {
    expect(sources.layouts).toContain('title="Deployment"')
    expect(sources.layouts).toContain('title="Video walls"')
    expect(sources.layouts).toContain('id="canvas-layout-lead"')
    expect(sources.layouts).toContain('id="canvas-layout-identify"')
    expect(sources.layouts).toContain('Save the layout before deploying, releasing or identifying.')
    expect((sources.layouts.match(/disabled=\{dirty \|\| busy\}/g) ?? []).length).toBe(4)
  })

  it('splits the arrangement editor into labelled console panels', () => {
    for (const title of ['Arrangement', 'Album', 'Display options', 'Wall preview', 'Readiness']) {
      expect(sources.arrangement).toContain(`title="${title}"`)
    }
    expect(sources.arrangement).toContain("title={config.arrangement === 'grid' ? 'Slot tuning' : 'Frames'}")
    expect(sources.arrangement).toContain('Unpublished changes')
    expect(sources.arrangement).toContain('Ready to deploy.')
    expect(sources.arrangement).toContain('max={600}')
  })

  it('keeps album editing organised into playback, composition, scenes and readiness', () => {
    for (const title of ['Playback', 'Scenes', 'Readiness']) {
      expect(sources.albumEditor).toContain(`title="${title}"`)
    }
    expect(sources.albumEditor).toContain('Choose a scene type')
    expect(sources.albumEditor).toContain('Unpublished changes')
    expect(sources.albumEditor).toContain('<CanvasAlbumOptions')
    expect(sources.albumEditor).not.toContain('onChange({ ...album')
    expect(sources.albums).toContain('Save album')
  })

  it('surfaces canvas status as console summaries and grouped panels', () => {
    expect(sources.status).toContain('title={group.canvasName}')
    expect(sources.status).toContain('Slots reporting')
    expect(sources.status).toContain('With problems')
    expect(sources.status).toContain('<StatusBadge tone="success" dot>OK</StatusBadge>')
    expect(sources.status).toContain("role=\"status\"")
    expect(sources.status).not.toContain('Date.now()')
    for (const heading of ['Marker', 'Frame', 'Last seen', 'Delivered', 'Rendering', 'Clock', 'Viewport', 'FPS', 'Problems']) {
      expect(sources.status).toContain(`>${heading}</TableHead>`)
    }
  })

  it('keeps the sticky console tab bar aligned with the rest of the editor drawer', () => {
    expect(sources.panel).toContain('sticky top-0 z-10')
    expect(sources.panel).toContain('p-4 lg:p-5')
    expect(sources.panel).toContain('bg-background text-foreground')
    expect(sources.panel).toContain('TAB_ICONS')
    expect(sources.panel).toContain('<TabsList variant="line"')
  })
})
