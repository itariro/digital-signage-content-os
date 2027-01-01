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
import { marqueeAuthoringIssues } from '@/lib/canvas/schema'
import type { Album, CanvasAlbum, CanvasTemplateId } from '@/lib/types'
import { consoleTemplateWriteClient, createCanvasTemplate } from '@/lib/canvas/template-service'
import { StatusBadge } from '../frame-admin/status-badge'
import { AlbumEditor } from './album-editor'
import {
  CanvasDetail,
  CanvasSidebar,
  CanvasSidebarEmpty,
  CanvasSidebarItem,
  CanvasSidebarLayout,
  CanvasSidebarList,
} from './canvas-sidebar'
import { TemplatePicker } from './template-picker'
import { useAlertConfirmation } from '@/components/ui/use-alert-confirmation'

function errorMessage(e: unknown) {
  return e instanceof Error ? e.message : 'Something went wrong'
}

export function AlbumsTab() {
  const { store, createAlbum, updateAlbum, deleteAlbum } = useCanvasLibrary()
  const { requestConfirmation, confirmationDialog } = useAlertConfirmation()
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

  const savedAlbum = useMemo(
    () => (draft ? store.albums.find((album) => album.id === draft.id) ?? null : null),
    [draft, store.albums],
  )
  const authoringIssues = useMemo(
    () => marqueeAuthoringIssues(draft as CanvasAlbum | null, savedAlbum as CanvasAlbum | null),
    [draft, savedAlbum],
  )
  const dirty = useMemo(() => {
    if (!draft) return false
    return JSON.stringify(draft) !== JSON.stringify(savedAlbum)
  }, [draft, savedAlbum])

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
    if (!draft || authoringIssues.length > 0) return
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

  function remove(album: Album) {
    requestConfirmation({
      title: `Delete "${album.name}"?`,
      description: 'Layouts using this album will fall back to the photo library.',
      confirmLabel: 'Delete album',
      destructive: true,
      onConfirm: async () => {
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
    })
  }

  function selectAlbum(nextId: string) {
    if (nextId === openId) return
    if (dirty) {
      requestConfirmation({
        title: 'Discard unpublished album changes?',
        description: 'Your changes to this album have not been saved.',
        confirmLabel: 'Discard changes',
        onConfirm: () => setOpenId(nextId),
      })
      return
    }
    setOpenId(nextId)
  }

  return (
    <CanvasSidebarLayout>
      <CanvasSidebar
        title="Canvas albums"
        count={visibleAlbums.length}
        actions={
          <>
            <EditorButton
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setTemplateOpen(true)}
              className="h-8 w-full justify-start text-xs"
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
              className="h-8 w-full justify-start text-xs"
            >
              <Plus className="mr-1.5 size-3.5" aria-hidden />
              {busy ? 'Working…' : 'New album'}
            </EditorButton>
          </>
        }
      >
        {visibleAlbums.length === 0 ? (
          <CanvasSidebarEmpty>
            No canvas albums yet. Create one from a starter show or start blank.
          </CanvasSidebarEmpty>
        ) : (
          <CanvasSidebarList>
            {visibleAlbums.map((album) => {
              const selected = album.id === openId
              const scenes = album.scenes ?? []
              const enabled = scenes.filter((scene) => scene.enabled).length
              return (
                <CanvasSidebarItem
                  key={album.id}
                  selected={selected}
                  onSelect={() => selectAlbum(album.id)}
                  title={album.name || 'Untitled album'}
                  meta={`${enabled}/${scenes.length} scene${scenes.length === 1 ? '' : 's'} enabled`}
                  badge={selected ? <StatusBadge tone="info">Editing</StatusBadge> : undefined}
                />
              )
            })}
          </CanvasSidebarList>
        )}
      </CanvasSidebar>

      <CanvasDetail>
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
              savedAlbum={savedAlbum}
              geometry={geometry}
              dirty={dirty}
              onChange={setDraft}
              onDelete={() => void remove(draft)}
            />
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-4 py-3">
              <p className="text-[11px] leading-snug text-muted-foreground">
                {dirty
                  ? authoringIssues.length > 0
                    ? authoringIssues[0]
                    : 'Save to publish these album changes to the library.'
                  : 'This album matches the saved library.'}
              </p>
              <EditorButton
                type="button"
                variant="primary"
                size="sm"
                onClick={() => void save()}
                disabled={!dirty || busy || authoringIssues.length > 0}
                className="h-8 text-xs"
              >
                <Save className="mr-1.5 size-3.5" aria-hidden />
                {busy ? 'Working…' : 'Save album'}
              </EditorButton>
            </div>
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-border bg-card/40 p-6 text-center">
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
      </CanvasDetail>
      {confirmationDialog}
    </CanvasSidebarLayout>
  )
}
