'use client'

import { useEffect, useMemo, useState } from 'react'
import { CircleStop, Eraser, LayoutTemplate, Plus, Rocket, Save, ScanLine, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { EditorButton, IconButton } from '@/components/editor/controls'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { emptyCanvasConfig } from '@/lib/canvas/defaults'
import { useCanvasLibrary, type CanvasFrame } from '@/hooks/use-canvas-library'
import type { Layout } from '@/lib/types'
import { cn } from '@/lib/utils'
import { ConsolePanel } from '../frame-admin/console-panel'
import type { StatusTone } from '../frame-admin/format'
import { StatusBadge } from '../frame-admin/status-badge'
import { ArrangementEditor } from './arrangement-editor'

function errorMessage(e: unknown) {
  return e instanceof Error ? e.message : 'Something went wrong'
}

function layoutState(layout: Layout, frames: CanvasFrame[]) {
  const users = frames.filter((frame) => frame.inCanvas?.canvasId === layout.id)
  const scheduled = users.some((frame) => frame.inCanvas?.state === 'scheduled')
  const live = users.some((frame) => frame.inCanvas?.state === 'live')
  const label = scheduled ? 'Scheduled' : live ? 'Live' : 'Draft'
  const tone: StatusTone = scheduled ? 'info' : live ? 'success' : 'neutral'
  return { users, label, tone }
}

export function LayoutsTab() {
  const { store, frames, createLayout, updateLayout, deleteLayout, deploy, release, identify } = useCanvasLibrary()
  const [openId, setOpenId] = useState<string | null>(null)
  const [draft, setDraft] = useState<Layout | null>(null)
  const [leadSeconds, setLeadSeconds] = useState(15)
  const [identifySeconds, setIdentifySeconds] = useState(20)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!openId) return
    setDraft(store.layouts.find((layout) => layout.id === openId) ?? null)
  }, [openId, store.layouts])

  const dirty = useMemo(() => {
    if (!draft) return false
    const saved = store.layouts.find((layout) => layout.id === draft.id)
    return JSON.stringify(draft) !== JSON.stringify(saved)
  }, [draft, store.layouts])

  const canvasLayouts = useMemo(
    () => store.layouts.filter((layout) => layout.kind === 'canvas'),
    [store.layouts],
  )

  async function run(fn: () => Promise<unknown>, message: string) {
    setBusy(true)
    try {
      await fn()
      toast.success(message)
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  async function create() {
    await run(async () => {
      const { id } = await createLayout(`Canvas ${store.layouts.length + 1}`, emptyCanvasConfig())
      setOpenId(id)
    }, 'Canvas layout created')
  }

  async function save() {
    if (!draft) return
    await run(() => updateLayout(draft.id, draft), 'Layout saved to the library')
  }

  async function remove(layout: Layout) {
    if (!window.confirm(`Delete "${layout.name}"? Release it first if it is live.`)) return
    await run(async () => {
      await deleteLayout(layout.id)
      if (openId === layout.id) {
        setOpenId(null)
        setDraft(null)
      }
    }, 'Layout deleted')
  }

  function selectLayout(nextId: string) {
    if (nextId === openId) return
    if (dirty && !window.confirm('Discard unpublished changes to this layout?')) return
    setOpenId(nextId)
  }

  const openLayout = canvasLayouts.find((layout) => layout.id === openId) ?? null
  const selectedState = openLayout ? layoutState(openLayout, frames) : null
  const selectedAlbum = draft ? store.albums.find((album) => album.id === draft.settings.albumId) ?? null : null

  return (
    <div className="@container">
      <div className="grid gap-4 @3xl:grid-cols-[minmax(220px,260px)_minmax(0,1fr)]">
        <ConsolePanel
          title="Canvas layouts"
          subtitle="Walls deployed to frames"
          meta={
            <span className="text-[11px] tabular-nums text-muted-foreground">{canvasLayouts.length}</span>
          }
          actions={
            <EditorButton
              type="button"
              variant="primary"
              size="sm"
              onClick={() => void create()}
              disabled={busy}
              className="h-8 text-xs"
            >
              <Plus className="mr-1.5 size-3.5" aria-hidden />
              {busy ? 'Working…' : 'New layout'}
            </EditorButton>
          }
        >
          {canvasLayouts.length === 0 ? (
            <p className="px-4 py-6 text-xs leading-relaxed text-muted-foreground">
              No canvas layouts yet. Create one to arrange frames into a wall.
            </p>
          ) : (
            <ul className="flex flex-col gap-2 p-3">
              {canvasLayouts.map((layout) => {
                const { users, label, tone } = layoutState(layout, frames)
                const selected = layout.id === openId
                const slotCount = layout.canvas?.slots.length ?? 0
                return (
                  <li key={layout.id}>
                    <button
                      type="button"
                      onClick={() => selectLayout(layout.id)}
                      aria-current={selected ? 'true' : undefined}
                      className={cn(
                        'w-full rounded-md border p-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring',
                        selected
                          ? 'border-primary bg-muted/60 ring-1 ring-primary/50'
                          : 'border-border bg-card hover:border-primary/50 hover:bg-muted/30',
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13px] font-semibold leading-tight text-foreground">
                            {layout.name || 'Untitled canvas'}
                          </p>
                          <p className="mt-1 font-mono text-[11px] leading-tight text-muted-foreground">
                            {slotCount} slot{slotCount === 1 ? '' : 's'} · {users.length} frame{users.length === 1 ? '' : 's'}
                          </p>
                        </div>
                        <StatusBadge tone={tone} dot>
                          {label}
                        </StatusBadge>
                      </div>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </ConsolePanel>

        {draft && openLayout ? (
          <div className="flex min-w-0 flex-col gap-4">
            <header className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="truncate text-lg font-semibold tracking-tight text-foreground">
                    {draft.name || 'Untitled canvas'}
                  </h2>
                  {selectedState ? (
                    <StatusBadge tone={selectedState.tone} dot>
                      {selectedState.label}
                    </StatusBadge>
                  ) : null}
                </div>
                <p className="mt-1 font-mono text-[11px] leading-snug text-muted-foreground">
                  {draft.canvas?.slots.length ?? 0} slots · {selectedState?.users.length ?? 0} frames
                  {selectedAlbum ? ` · ${selectedAlbum.name}` : ' · No album selected'}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <IconButton
                  label={`Delete ${draft.name}`}
                  onClick={() => void remove(draft)}
                  className="hover:text-destructive"
                >
                  <Trash2 className="size-4" aria-hidden />
                </IconButton>
                <EditorButton
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => void save()}
                  disabled={!dirty || busy}
                  className="h-8 text-xs"
                >
                  <Save className="mr-1.5 size-3.5" aria-hidden />
                  {busy ? 'Working…' : 'Save layout'}
                </EditorButton>
              </div>
            </header>

            <ConsolePanel
              title="Deployment"
              subtitle="Schedule, release, or identify this wall on its assigned frames"
            >
              <div className="grid gap-3 p-4 @xl:grid-cols-2">
                <Field className="gap-1">
                  <FieldLabel htmlFor="canvas-layout-lead">Lead time (seconds)</FieldLabel>
                  <Input
                    id="canvas-layout-lead"
                    aria-label="Lead seconds"
                    type="number"
                    min={0}
                    max={600}
                    value={leadSeconds}
                    onChange={(e) => setLeadSeconds(Number(e.target.value))}
                    className="h-8 font-mono text-xs tabular-nums"
                  />
                  <p className="text-[11px] text-muted-foreground">Delay between queuing a deploy and going live.</p>
                </Field>
                <Field className="gap-1">
                  <FieldLabel htmlFor="canvas-layout-identify">Identify duration (seconds)</FieldLabel>
                  <Input
                    id="canvas-layout-identify"
                    aria-label="Identify seconds"
                    type="number"
                    min={0}
                    max={120}
                    value={identifySeconds}
                    onChange={(e) => setIdentifySeconds(Number(e.target.value))}
                    className="h-8 font-mono text-xs tabular-nums"
                  />
                  <p className="text-[11px] text-muted-foreground">How long slot markers stay visible on the wall.</p>
                </Field>
              </div>
              <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-3">
                <EditorButton
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void run(() => deploy(draft.id, { leadMs: leadSeconds * 1000 }), 'Canvas scheduled')}
                  disabled={dirty || busy}
                  className="h-8 text-xs"
                >
                  <Rocket className="mr-1.5 size-3.5" aria-hidden />
                  Deploy
                </EditorButton>
                <EditorButton
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void run(() => release(draft.id), 'Canvas released')}
                  disabled={dirty || busy}
                  className="h-8 text-xs"
                >
                  <CircleStop className="mr-1.5 size-3.5" aria-hidden />
                  Release
                </EditorButton>
                <EditorButton
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void run(() => identify(draft.id, identifySeconds), 'Identification started')}
                  disabled={dirty || busy}
                  className="h-8 text-xs"
                >
                  <ScanLine className="mr-1.5 size-3.5" aria-hidden />
                  Identify
                </EditorButton>
                <EditorButton
                  type="button"
                  variant="quiet"
                  size="sm"
                  onClick={() => void run(() => identify(draft.id, 0), 'Identification cleared')}
                  disabled={dirty || busy}
                  className="h-8 text-xs"
                >
                  <Eraser className="mr-1.5 size-3.5" aria-hidden />
                  Clear markers
                </EditorButton>
                {dirty ? (
                  <p className="basis-full text-[11px] text-warning">
                    Save the layout before deploying, releasing or identifying.
                  </p>
                ) : null}
              </div>
            </ConsolePanel>

            <ArrangementEditor
              layout={draft}
              store={store}
              frames={frames}
              dirty={dirty}
              onChange={setDraft}
            />
          </div>
        ) : (
          <div className="flex min-h-72 items-center justify-center rounded-lg border border-dashed border-border bg-card/40 p-6 text-center">
            <div className="flex max-w-xs flex-col items-center gap-2">
              <LayoutTemplate className="size-5 text-muted-foreground" aria-hidden />
              <h2 className="text-sm font-semibold text-foreground">
                {canvasLayouts.length === 0 ? 'No canvas layouts yet' : 'Select a canvas layout'}
              </h2>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {canvasLayouts.length === 0
                  ? 'Create a layout, assign frames to its slots and pick an album to start a wall.'
                  : 'Choose a layout from the list to edit its arrangement, display options and deployment.'}
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
