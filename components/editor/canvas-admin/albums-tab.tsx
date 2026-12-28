'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { GalleryVerticalEnd, Plus, Save, Sparkles } from 'lucide-react'
import { mutate as revalidateAll } from 'swr'
import { toast } from 'sonner'
import { EditorButton } from '@/components/editor/controls'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { useCanvasLibrary } from '@/hooks/use-canvas-library'
import { resolveGeometry } from '@/lib/canvas/geometry'
import { emptyCanvasConfig } from '@/lib/canvas/defaults'
import type { Album, CanvasTemplateId } from '@/lib/types'
import { consoleTemplateWriteClient, createCanvasTemplate } from '@/lib/canvas/template-service'
import { cn } from '@/lib/utils'
import { ConsolePanel } from '../frame-admin/console-panel'
import { StatusBadge } from '../frame-admin/status-badge'
import { AlbumEditor } from './album-editor'
import { TemplatePicker } from './template-picker'

function errorMessage(e: unknown) {
  return e instanceof Error ? e.message : 'Something went wrong'
}

export function AlbumsTab() {
  const { store, createAlbum, updateAlbum, deleteAlbum } = useCanvasLibrary()
  const [openId, setOpenId] = useState<string | null>(null)
  const [draft, setDraft] = useState<Album | null>(null)
  const [busy, setBusy] = useState(false)
  const [templateOpen, setTemplateOpen] = useState(false)
  const [templateError, setTemplateError] = useState<string | null>(null)
  const [templateBusy, setTemplateBusy] = useState(false)
  const templateBusyRef = useRef(false)
  const visibleAlbums = useMemo(() => store.albums.filter((album) => album.theme === 'canvas'), [store.albums])
  const geometry = useMemo(() => resolveGeometry(emptyCanvasConfig()), [])

  const pickTemplate = async (id: CanvasTemplateId) => {
    if (templateBusyRef.current) return
    templateBusyRef.current = true
    setTemplateBusy(true)
    setTemplateError(null)
    try {
      await createCanvasTemplate(id, consoleTemplateWriteClient())
      setTemplateOpen(false)
      await revalidateAll(() => true)
    } catch (error) {
      setTemplateError(error instanceof Error ? error.message : 'Could not create the starter show')
    } finally {
      templateBusyRef.current = false
      setTemplateBusy(false)
    }
  }

  useEffect(() => {
    if (!openId) return
    setDraft(visibleAlbums.find((album) => album.id === openId) ?? null)
  }, [openId, visibleAlbums])

  const dirty = useMemo(() => {
    if (!draft) return false
    const saved = store.albums.find((album) => album.id === draft.id)
    return JSON.stringify(draft) !== JSON.stringify(saved)
  }, [draft, store.albums])

  async function create() {
    setBusy(true)
    try {
      const { id } = await createAlbum(`Canvas scenes ${visibleAlbums.length + 1}`)
      setOpenId(id)
      toast.success('Canvas album created with a sync test scene')
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    if (!draft) return
    setBusy(true)
    try {
      await updateAlbum(draft.id, draft)
      toast.success('Album saved to the library')
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  async function remove(album: Album) {
    if (!window.confirm(`Delete "${album.name}"?`)) return
    setBusy(true)
    try {
      await deleteAlbum(album.id)
      if (openId === album.id) {
        setOpenId(null)
        setDraft(null)
      }
      toast.success('Album deleted')
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  function selectAlbum(nextId: string) {
    if (nextId === openId) return
    if (dirty && !window.confirm('Discard unpublished changes to this album?')) return
    setOpenId(nextId)
  }

  return (
    <div className="@container">
      <div className="grid gap-4 @3xl:grid-cols-[minmax(220px,260px)_minmax(0,1fr)]">
        <ConsolePanel
          title="Canvas albums"
          subtitle="Scenes and shows for canvas layouts"
          meta={
            <span className="text-[11px] tabular-nums text-muted-foreground">{visibleAlbums.length}</span>
          }
        >
          <div className="flex flex-col gap-3 p-3">
            <div className="flex flex-col gap-2">
              <EditorButton
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setTemplateOpen(true)}
                className="h-8 justify-start text-xs"
              >
                <Sparkles className="mr-1.5 size-3.5" aria-hidden />
                New from template
              </EditorButton>
              <EditorButton
                type="button"
                variant="primary"
                size="sm"
                onClick={() => void create()}
                disabled={busy}
                className="h-8 justify-start text-xs"
              >
                <Plus className="mr-1.5 size-3.5" aria-hidden />
                {busy ? 'Working…' : 'New album'}
              </EditorButton>
            </div>

            {visibleAlbums.length === 0 ? (
              <p className="text-xs leading-relaxed text-muted-foreground">
                No canvas albums yet. Create one from a starter show or start blank.
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {visibleAlbums.map((album) => {
                  const selected = album.id === openId
                  const scenes = album.scenes ?? []
                  const enabled = scenes.filter((scene) => scene.enabled).length
                  return (
                    <li key={album.id}>
                      <button
                        type="button"
                        onClick={() => selectAlbum(album.id)}
                        aria-current={selected ? 'true' : undefined}
                        className={cn(
                          'w-full rounded-md border p-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring',
                          selected
                            ? 'border-primary bg-muted/60 ring-1 ring-primary/50'
                            : 'border-border bg-card hover:border-primary/50 hover:bg-muted/30',
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="min-w-0 flex-1 truncate text-[13px] font-semibold leading-tight text-foreground">
                            {album.name || 'Untitled album'}
                          </p>
                          {selected ? <StatusBadge tone="info">Editing</StatusBadge> : null}
                        </div>
                        <p className="mt-1 font-mono text-[11px] leading-tight text-muted-foreground">
                          {enabled}/{scenes.length} scene{scenes.length === 1 ? '' : 's'} enabled
                        </p>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </ConsolePanel>

        <div className="flex min-w-0 flex-col gap-4">
          {templateOpen ? (
            <TemplatePicker
              disabled={templateBusy}
              onPick={(id) => void pickTemplate(id)}
              onClose={() => setTemplateOpen(false)}
            />
          ) : null}
          {templateError ? (
            <Alert variant="destructive" className="border-destructive/40 bg-destructive/10">
              <AlertDescription className="text-xs">{templateError}</AlertDescription>
            </Alert>
          ) : null}

          {draft ? (
            <>
              <AlbumEditor
                album={draft}
                geometry={geometry}
                dirty={dirty}
                onChange={setDraft}
                onDelete={() => void remove(draft)}
              />
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-4 py-3">
                <p className="text-[11px] leading-snug text-muted-foreground">
                  {dirty
                    ? 'Save to publish these album changes to the library.'
                    : 'This album matches the saved library.'}
                </p>
                <EditorButton
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => void save()}
                  disabled={!dirty || busy}
                  className="h-8 text-xs"
                >
                  <Save className="mr-1.5 size-3.5" aria-hidden />
                  {busy ? 'Working…' : 'Save album'}
                </EditorButton>
              </div>
            </>
          ) : (
            <div className="flex min-h-72 items-center justify-center rounded-lg border border-dashed border-border bg-card/40 p-6 text-center">
              <div className="flex max-w-xs flex-col items-center gap-2">
                <GalleryVerticalEnd className="size-5 text-muted-foreground" aria-hidden />
                <h2 className="text-sm font-semibold text-foreground">
                  {visibleAlbums.length === 0 ? 'No canvas albums yet' : 'Select a canvas album'}
                </h2>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {visibleAlbums.length === 0
                    ? 'Start from a template or create a blank album, then add scenes for the wall.'
                    : 'Choose an album from the list to edit its playback, composition and scenes.'}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
