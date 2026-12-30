'use client'

import { useState } from 'react'
import { CheckCircle2, ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react'
import { EditorButton, IconButton, SelectField, SliderField } from '@/components/editor/controls'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { canvasSceneSchema, marqueeAuthoringIssues } from '@/lib/canvas/schema'
import { syncCanvasAlbumLayers } from '@/lib/canvas/composition'
import { SCENE_FIELDS } from '@/lib/canvas/scenes/fields'
import { SCENE_META, defaultScene } from '@/lib/canvas/scenes/registry'
import type { CanvasAlbum, CanvasScene, CanvasSceneType } from '@/lib/types'
import type { ResolvedGeometry } from '@/lib/canvas/geometry'
import type { Album, CanvasAlbumSlideshow } from '@/lib/canvas/admin-types'
import { cn } from '@/lib/utils'
import { ConsolePanel } from '../frame-admin/console-panel'
import { StatusBadge } from '../frame-admin/status-badge'
import { CanvasAlbumOptions } from './canvas-album-options'
import { SceneFields } from './scene-fields'

function normaliseConfig(scene: CanvasScene): CanvasScene {
  const config = structuredClone(scene.config) as Record<string, unknown>
  if (scene.type === 'marquee' && config.lines && !Array.isArray(config.lines) && typeof config.lines === 'object') {
    const wrapper = config.lines as { lines?: string[]; strip?: unknown }
    config.lines = wrapper.lines ?? []
    if (wrapper.strip && typeof wrapper.strip === 'object') config.strip = wrapper.strip
  }
  if (scene.type === 'bounce') {
    const logo = (config.logo as Record<string, unknown>) ?? {}
    const tint = (config.tint as Record<string, unknown>) ?? {}
    if (logo.src && typeof logo.src === 'object') logo.src = ''
    if (tint.colors && !Array.isArray(tint.colors) && typeof tint.colors === 'object') {
      tint.colors = (tint.colors as { colors?: string[] }).colors ?? []
    }
  }
  return { ...scene, config } as CanvasScene
}

function problemsFor(album: Album, savedAlbum?: Album | null): string[] {
  const problems: string[] = []
  const scenes = (album.scenes ?? []).filter((scene) => scene.enabled)
  if (scenes.length === 0) problems.push('Enable at least one scene before going live.')
  for (const scene of album.scenes ?? []) {
    const parsed = canvasSceneSchema.safeParse(normaliseConfig(scene))
    if (!parsed.success) {
      problems.push(`${scene.name}: ${parsed.error.issues[0]?.message ?? 'invalid scene'}`)
      continue
    }
    if (scene.durationSec < 5 || scene.durationSec > 600) problems.push(`${scene.name}: duration must be 5 to 600 s.`)
    const json = JSON.stringify(scene.config)
    if (json.includes('/api/uploads/') || json.includes('/api/media/')) {
      problems.push(`${scene.name}: embed logos as data URIs, not upload URLs.`)
    }
  }
  problems.push(...marqueeAuthoringIssues(album as CanvasAlbum, savedAlbum as CanvasAlbum | null | undefined))
  return problems
}

export function AlbumEditor({
  album,
  savedAlbum,
  geometry,
  dirty,
  onChange,
  onDelete,
}: {
  album: Album
  savedAlbum?: Album | null
  geometry: ResolvedGeometry
  dirty: boolean
  onChange: (album: Album) => void
  onDelete: () => void
}) {
  const [expanded, setExpanded] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const problems = problemsFor(album, savedAlbum)
  const scenes = album.scenes ?? []
  const enabledCount = scenes.filter((scene) => scene.enabled).length

  function changeAlbum(next: Album) {
    const canvas = next as CanvasAlbum
    const order = canvas.slideshow.order
    const crossfadeMs = canvas.slideshow.canvas?.crossfadeMs ?? 400
    const layers = canvas.layers?.length
      ? canvas.layers.map((layer, index) =>
          index === 0 ? { ...layer, scenes: canvas.scenes, order, crossfadeMs } : layer,
        )
      : [{ id: 'base', name: 'Base', enabled: true, scenes: canvas.scenes ?? [], order, crossfadeMs }]
    onChange(syncCanvasAlbumLayers({ ...canvas, layers }) as Album)
  }

  function updateScene(id: string, fn: (scene: CanvasScene) => CanvasScene) {
    changeAlbum({ ...album, scenes: scenes.map((scene) => scene.id === id ? fn(scene) : scene) })
  }

  function addScene(type: CanvasSceneType) {
    changeAlbum({ ...album, scenes: [...scenes, defaultScene(type, geometry)] })
    setAdding(false)
  }

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <Input
          aria-label="Album name"
          value={album.name}
          maxLength={80}
          onChange={(e) => changeAlbum({ ...album, name: e.target.value })}
          className="h-9 min-w-0 flex-1 text-sm font-semibold"
        />
        <div className="flex shrink-0 items-center gap-2">
          <StatusBadge tone={dirty ? 'warning' : 'neutral'} dot>
            {dirty ? 'Unpublished changes' : 'All changes saved'}
          </StatusBadge>
          <IconButton label="Delete album" onClick={onDelete} className="hover:text-destructive">
            <Trash2 className="size-4" aria-hidden />
          </IconButton>
        </div>
      </header>

      <ConsolePanel title="Playback" subtitle="How scenes advance across the wall">
        <div className="grid gap-4 p-4 @xl:grid-cols-2">
          <SelectField
            label="Scene order"
            value={album.slideshow.order}
            options={[{ value: 'sequence', label: 'Sequence' }, { value: 'shuffle', label: 'Shuffle' }]}
            onChange={(v) => changeAlbum({ ...album, slideshow: { ...album.slideshow, order: v as CanvasAlbumSlideshow['order'] } })}
          />
          <SliderField
            label="Crossfade"
            value={album.slideshow.canvas?.crossfadeMs ?? 400}
            min={0}
            max={1500}
            step={50}
            suffix="ms"
            onChange={(v) => changeAlbum({
              ...album,
              slideshow: { ...album.slideshow, canvas: { crossfadeMs: v } },
            })}
          />
        </div>
      </ConsolePanel>

      <CanvasAlbumOptions album={album as CanvasAlbum} onChange={changeAlbum} />

      <ConsolePanel
        title="Scenes"
        subtitle="Enabled scenes play in order across the wall"
        meta={
          <span className="text-[11px] tabular-nums text-muted-foreground">
            {enabledCount} of {scenes.length} enabled
          </span>
        }
        actions={
          <EditorButton
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setAdding((v) => !v)}
            className="h-8 text-xs"
          >
            <Plus className="mr-1.5 size-3.5" aria-hidden />
            Add scene
          </EditorButton>
        }
      >
        {adding ? (
          <div className="border-b border-border bg-muted/30 p-3">
            <p className="mb-2 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              Choose a scene type
            </p>
            <div className="grid grid-cols-2 gap-2">
              {(Object.keys(SCENE_META) as CanvasSceneType[]).map((type) => {
                const meta = SCENE_META[type]
                return (
                  <EditorButton
                    key={type}
                    type="button"
                    variant="secondary"
                    onClick={() => addScene(type)}
                    className="h-9 justify-start gap-2 px-3 text-xs"
                  >
                    <meta.icon className="size-4 shrink-0 text-primary" aria-hidden />
                    {meta.label}
                  </EditorButton>
                )
              })}
            </div>
          </div>
        ) : null}

        {scenes.length === 0 ? (
          <p className="px-4 py-6 text-xs leading-relaxed text-muted-foreground">
            No scenes yet. Use Add scene to add the first one.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {scenes.map((scene) => {
              const meta = SCENE_META[scene.type]
              const open = expanded === scene.id
              return (
                <li key={scene.id} className="flex flex-col">
                  <div className="flex items-center gap-2 px-4 py-2.5">
                    <Checkbox
                      aria-label={`Enable ${scene.name}`}
                      checked={scene.enabled}
                      onCheckedChange={(checked) => updateScene(scene.id, (s) => ({ ...s, enabled: checked === true }))}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setExpanded(open ? null : scene.id)}
                      aria-expanded={open}
                      className="h-auto min-w-0 flex-1 justify-start gap-2 px-1.5 py-1.5 text-left font-normal hover:bg-muted/40"
                    >
                      <meta.icon
                        className={cn('size-4 shrink-0', scene.enabled ? 'text-primary' : 'text-muted-foreground')}
                        aria-hidden
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium leading-tight text-foreground">
                          {scene.name}
                        </span>
                        <span className="mt-0.5 block text-[11px] leading-tight text-muted-foreground">
                          {meta.label} · {scene.durationSec}s{scene.enabled ? '' : ' · disabled'}
                        </span>
                      </span>
                      {open ? (
                        <ChevronUp className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                      ) : (
                        <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                      )}
                    </Button>
                    <IconButton
                      label={`Delete ${scene.name}`}
                      onClick={() => changeAlbum({ ...album, scenes: scenes.filter((s) => s.id !== scene.id) })}
                      className="hover:text-destructive"
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </IconButton>
                  </div>
                  {open ? (
                    <div className="flex flex-col gap-3 border-t border-border bg-muted/20 px-4 py-3">
                      <Input
                        aria-label="Scene name"
                        value={scene.name}
                        maxLength={60}
                        onChange={(e) => updateScene(scene.id, (s) => ({ ...s, name: e.target.value }))}
                        className="h-9 text-xs"
                      />
                      <SliderField
                        label="Duration"
                        value={scene.durationSec}
                        min={5}
                        max={600}
                        step={5}
                        suffix="s"
                        onChange={(v) => updateScene(scene.id, (s) => ({ ...s, durationSec: v }))}
                      />
                      <SceneFields
                        fields={SCENE_FIELDS[scene.type]}
                        config={scene.config as unknown as Record<string, unknown>}
                        onChange={(config) => updateScene(scene.id, (s) => normaliseConfig({ ...s, config } as CanvasScene))}
                      />
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}
      </ConsolePanel>

      <ConsolePanel
        title="Readiness"
        subtitle="Checks that gate going live"
        meta={
          <StatusBadge tone={problems.length === 0 ? 'success' : 'warning'} dot>
            {problems.length === 0 ? 'Ready to deploy' : `${problems.length} to resolve`}
          </StatusBadge>
        }
      >
        {problems.length === 0 ? (
          <p className="flex items-center gap-2 px-4 py-3 text-xs text-muted-foreground">
            <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden />
            Ready to deploy.
          </p>
        ) : (
          <ul className="flex list-disc flex-col gap-1 px-8 py-3 text-xs text-foreground marker:text-warning">
            {problems.map((problem) => <li key={problem}>{problem}</li>)}
          </ul>
        )}
      </ConsolePanel>
    </div>
  )
}
