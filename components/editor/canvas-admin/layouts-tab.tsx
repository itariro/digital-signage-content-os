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
import { ConsolePanel } from '../frame-admin/console-panel'
import type { StatusTone } from '../frame-admin/format'
import { StatusBadge } from '../frame-admin/status-badge'
import { ArrangementEditor } from './arrangement-editor'
import { useAlertConfirmation } from '@/components/ui/use-alert-confirmation'
import {
  CanvasDetail,
  CanvasSidebar,
  CanvasSidebarEmpty,
  CanvasSidebarItem,
  CanvasSidebarLayout,
  CanvasSidebarList,
} from './canvas-sidebar'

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
  const { requestConfirmation, confirmationDialog } = useAlertConfirmation()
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
      const { id } = await createLayout(`Video wall ${store.layouts.length + 1}`, emptyCanvasConfig())
      setOpenId(id)
    }, 'Video wall created')
  }

  async function save() {
    if (!draft) return
    await run(() => updateLayout(draft.id, draft), 'Video wall saved to the library')
  }

  function remove(layout: Layout) {
    requestConfirmation({
      title: `Delete video wall "${layout.name}"?`,
      description: 'Release it first if it is live.',
      confirmLabel: 'Delete video wall',
      destructive: true,
      onConfirm: () => run(async () => {
        await deleteLayout(layout.id)
        if (openId === layout.id) {
          setOpenId(null)
          setDraft(null)
        }
      }, 'Video wall deleted'),
    })
  }

  function selectLayout(nextId: string) {
    if (nextId === openId) return
    if (dirty) {
      requestConfirmation({
        title: 'Discard unpublished layout changes?',
        description: 'Your changes to this video wall have not been saved.',
        confirmLabel: 'Discard changes',
        onConfirm: () => setOpenId(nextId),
      })
      return
    }
    setOpenId(nextId)
  }

  const openLayout = canvasLayouts.find((layout) => layout.id === openId) ?? null
  const selectedState = openLayout ? layoutState(openLayout, frames) : null
  const selectedAlbum = draft ? store.albums.find((album) => album.id === draft.settings.albumId) ?? null : null
  const draftFrameCount = draft?.canvas?.slots.filter((slot) => Boolean(slot.frameId)).length ?? 0

  return (
    <CanvasSidebarLayout>
      <CanvasSidebar
        title="Video walls"
        count={canvasLayouts.length}
        actions={
          <EditorButton
            type="button"
            variant="primary"
            size="sm"
            onClick={() => void create()}
            disabled={busy}
            className="h-8 w-full justify-start text-xs"
          >
            <Plus className="mr-1.5 size-3.5" aria-hidden />
            {busy ? 'Working…' : 'New video wall'}
          </EditorButton>
        }
      >
        {canvasLayouts.length === 0 ? (
          <CanvasSidebarEmpty>
            No canvas layouts yet. Create one to arrange frames into a wall.
          </CanvasSidebarEmpty>
        ) : (
          <CanvasSidebarList>
            {canvasLayouts.map((layout) => {
              const { users, label, tone } = layoutState(layout, frames)
              const slotCount = layout.canvas?.slots.length ?? 0
              return (
                <CanvasSidebarItem
                  key={layout.id}
                  selected={layout.id === openId}
                  onSelect={() => selectLayout(layout.id)}
                  title={layout.name || 'Untitled canvas'}
                  meta={`${slotCount} slot${slotCount === 1 ? '' : 's'} · ${users.length} frame${users.length === 1 ? '' : 's'}`}
                  badge={
                    <StatusBadge tone={tone} dot>
                      {label}
                    </StatusBadge>
                  }
                />
              )
            })}
          </CanvasSidebarList>
        )}
      </CanvasSidebar>

      <CanvasDetail>
        {draft && openLayout ? (
          <>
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
                  {draft.canvas?.slots.length ?? 0} slots · {draftFrameCount} frames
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
                  {busy ? 'Working…' : 'Save video wall'}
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
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-border bg-card/40 p-6 text-center">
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
      </CanvasDetail>
      {confirmationDialog}
    </CanvasSidebarLayout>
  )
}
