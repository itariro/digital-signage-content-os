'use client'

import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, CheckCircle2, Plus, Trash2 } from 'lucide-react'
import { ColorField, EditorButton, IconButton, SelectField, SliderField } from '@/components/editor/controls'
import { resolveGeometry, resolveGridCells, validateGeometry, type FrameScreenSize } from '@/lib/canvas/geometry'
import { nanoid } from 'nanoid'
import type { Album, CanvasConfig, CanvasSlot, FrameStore, Layout } from '@/lib/types'
import type { CanvasFrame } from '@/hooks/use-canvas-library'
import { createGridPreset } from '@/lib/canvas/arrangement'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { ConsolePanel } from '../frame-admin/console-panel'
import { StatusBadge } from '../frame-admin/status-badge'
import { WallPreview } from './wall-preview'
import { CanvasExtrasPanel } from './canvas-extras-panel'
import { CanvasGridEditor } from './canvas-grid-editor'

const ALIGN_OPTIONS = [
  { value: 'start', label: 'Start' },
  { value: 'center', label: 'Center' },
  { value: 'end', label: 'End' },
]

export function ArrangementEditor({
  layout,
  store,
  frames,
  dirty,
  onChange,
}: {
  layout: Layout
  store: FrameStore
  frames: CanvasFrame[]
  dirty: boolean
  onChange: (layout: Layout) => void
}) {
  const config = layout.canvas as CanvasConfig
  const [arrangementMessage, setArrangementMessage] = useState('')
  const frameSizes = useMemo<FrameScreenSize[]>(
    () => frames.map((frame) => ({ id: frame.id, screenWidthMm: frame.screenWidthMm, screenHeightMm: frame.screenHeightMm })),
    [frames],
  )
  const geometry = useMemo(() => resolveGeometry(config, frameSizes), [config, frameSizes])
  const issues = useMemo(() => validateGeometry(geometry), [geometry])
  const gridCells = useMemo(
    () => config.arrangement === 'grid' ? resolveGridCells(config, config.slots.length) : [],
    [config],
  )
  const canvasAlbums = store.albums.filter((album) => album.theme === 'canvas')
  const album: Album | null = canvasAlbums.find((entry) => entry.id === layout.settings.albumId) ?? null
  const hasEmptySlot = config.slots.some((slot) => !slot.frameId)
  const hasAlbum = Boolean(layout.settings.albumId)
  const readyToDeploy = issues.length === 0 && !hasEmptySlot && hasAlbum
  const problemCount = issues.length + (hasEmptySlot ? 1 : 0) + (hasAlbum ? 0 : 1)
  const slotLimit = config.arrangement === 'grid'
    ? Math.min(64, 16 * (config.gridColumns ?? Math.max(1, Math.ceil(Math.sqrt(config.slots.length)))))
    : 64

  function updateConfig(next: CanvasConfig) {
    onChange({ ...layout, canvas: next })
  }

  function updateSlot(id: string, fn: (slot: CanvasSlot) => CanvasSlot) {
    updateConfig({ ...config, slots: config.slots.map((slot) => slot.id === id ? fn(slot) : slot) })
  }

  function addSlot(frameId: string | null) {
    if (config.slots.length >= 64) return
    const slot: CanvasSlot = { id: nanoid(6), frameId, offset: { x: 0, y: 0 }, scale: 1 }
    if (config.arrangement !== 'grid') {
      updateConfig({ ...config, slots: [...config.slots, slot] })
      return
    }

    const slots = [...config.slots, slot]
    const cells = resolveGridCells({ ...config, slots }, slots.length)
    const cell = cells.at(-1)
    if (!cell || cell.row >= 16 || cell.col >= 16) return
    const gridRows = Math.max(config.gridRows ?? 1, ...cells.map((entry) => entry.row + 1))
    if (gridRows > 16) return
    updateConfig({
      ...config,
      gridRows,
      slots: [...config.slots, { ...slot, cell }],
    })
  }

  function moveSlot(id: string, delta: number) {
    const index = config.slots.findIndex((slot) => slot.id === id)
    const target = index + delta
    if (index < 0 || target < 0 || target >= config.slots.length) return
    const slots = [...config.slots]
    const [moved] = slots.splice(index, 1)
    slots.splice(target, 0, moved)
    updateConfig({ ...config, slots })
  }

  return (
    <div className="flex flex-col gap-4">
      <ConsolePanel
        title="Arrangement"
        subtitle="How the assigned frames are laid out on the wall"
        meta={
          <StatusBadge tone={dirty ? 'warning' : 'neutral'} dot>
            {dirty ? 'Unpublished changes' : 'All changes saved'}
          </StatusBadge>
        }
      >
        <div className="grid gap-4 p-4 @xl:grid-cols-2">
          <Field className="gap-1.5 @xl:col-span-2">
            <FieldLabel htmlFor="canvas-layout-name">Video wall name</FieldLabel>
            <Input
              id="canvas-layout-name"
              value={layout.name}
              maxLength={80}
              onChange={(e) => onChange({ ...layout, name: e.target.value })}
              className="h-9"
            />
          </Field>
          <SelectField
            label="Arrangement"
            value={config.arrangement}
            options={[
              { value: 'row', label: 'Row' },
              { value: 'column', label: 'Column' },
              { value: 'grid', label: 'Grid' },
            ]}
            onChange={(v) => {
              const arrangement = v as CanvasConfig['arrangement']
              if (arrangement !== 'grid') {
                setArrangementMessage('')
                updateConfig({ ...config, arrangement })
                return
              }
              const columns = Math.min(
                16,
                Math.max(1, config.gridColumns ?? Math.ceil(Math.sqrt(config.slots.length)), Math.ceil(config.slots.length / 16)),
              )
              const rows = Math.min(16, Math.max(config.gridRows ?? 1, Math.ceil(config.slots.length / columns)))
              const result = createGridPreset(config, rows, columns)
              if (!result.ok) {
                setArrangementMessage(result.error)
                return
              }
              setArrangementMessage('')
              updateConfig(result.config)
            }}
          />
          <SelectField
            label="Alignment"
            value={config.align}
            options={ALIGN_OPTIONS}
            onChange={(v) => updateConfig({ ...config, align: v as CanvasConfig['align'] })}
          />
          <SliderField
            label="Gap"
            value={config.gap}
            min={0}
            max={600}
            step={2}
            suffix="px"
            onChange={(v) => updateConfig({ ...config, gap: v })}
          />
        </div>
        {arrangementMessage ? (
          <p role="alert" className="px-4 pb-3 text-xs text-destructive">{arrangementMessage}</p>
        ) : null}
      </ConsolePanel>

      {config.arrangement === 'grid' ? (
        <CanvasGridEditor
          canvasId={layout.id}
          config={config}
          frames={frames}
          onChange={updateConfig}
        />
      ) : null}

      <ConsolePanel
        title={config.arrangement === 'grid' ? 'Slot tuning' : 'Frames'}
        subtitle={config.arrangement === 'grid'
          ? 'Fine-tune each assigned frame after arranging the grid'
          : 'Assign each slot to a physical or virtual frame and fine-tune its position'}
        meta={
          <span className="text-[11px] tabular-nums text-muted-foreground">
            {config.slots.length} slot{config.slots.length === 1 ? '' : 's'}
          </span>
        }
        actions={
          <EditorButton
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => addSlot(null)}
            disabled={config.slots.length >= slotLimit}
            className="h-8 text-xs"
          >
            <Plus className="mr-1.5 size-3.5" aria-hidden />
            Empty slot
          </EditorButton>
        }
      >
        {config.slots.length === 0 ? (
          <p className="px-4 py-6 text-xs leading-relaxed text-muted-foreground">
            No slots yet. Add an empty slot, then assign a frame to it.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {config.slots.map((slot, index) => {
              const frame = frames.find((entry) => entry.id === slot.frameId)
              const busy = frame?.inCanvas && frame.inCanvas.canvasId !== layout.id
              return (
                <li key={slot.id} className="flex flex-col gap-3 px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-md border border-border bg-muted font-mono text-[11px] tabular-nums text-muted-foreground">
                      {index + 1}
                    </span>
                    {config.arrangement === 'grid' ? (
                      <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
                        {frame?.name ?? 'Unassigned frame'}
                        {gridCells[index] ? ` · Row ${gridCells[index].row + 1}, column ${gridCells[index].col + 1}` : ''}
                      </span>
                    ) : (
                      <Select
                        items={[{ value: 'none', label: 'Empty slot' }, ...frames.map((entry) => ({
                          value: entry.id,
                          label: `${entry.name}${entry.inCanvas ? ` (${entry.inCanvas.state} on ${entry.inCanvas.name})` : ''}`,
                        }))]}
                        value={slot.frameId ?? 'none'}
                        onValueChange={(next) => next !== null && updateSlot(slot.id, (s) => ({ ...s, frameId: next === 'none' ? null : String(next) }))}
                      >
                        <SelectTrigger aria-label={`Frame for slot ${index + 1}`} className="h-8 min-w-0 flex-1 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent alignItemWithTrigger={false}>
                          <SelectGroup>
                            <SelectItem value="none">Empty slot</SelectItem>
                            {frames.map((entry) => (
                              <SelectItem
                                key={entry.id}
                                value={entry.id}
                                disabled={Boolean(entry.inCanvas && entry.inCanvas.canvasId !== layout.id)}
                              >
                                {entry.name}{entry.inCanvas ? ` (${entry.inCanvas.state} on ${entry.inCanvas.name})` : ''}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    )}
                    <div className="flex items-center gap-0.5">
                      {config.arrangement !== 'grid' && (
                        <>
                          <IconButton label={`Move slot ${index + 1} earlier`} disabled={index === 0} onClick={() => moveSlot(slot.id, -1)}>
                            <ArrowUp className="size-4" aria-hidden />
                          </IconButton>
                          <IconButton label={`Move slot ${index + 1} later`} disabled={index === config.slots.length - 1} onClick={() => moveSlot(slot.id, 1)}>
                            <ArrowDown className="size-4" aria-hidden />
                          </IconButton>
                        </>
                      )}
                      <IconButton
                        label={`Remove slot ${index + 1}`}
                        onClick={() => updateConfig({ ...config, slots: config.slots.filter((s) => s.id !== slot.id) })}
                        className="hover:text-destructive"
                      >
                        <Trash2 className="size-4" aria-hidden />
                      </IconButton>
                    </div>
                  </div>
                  {busy ? <p className="text-[11px] text-warning">Already used by another canvas.</p> : null}
                  <div className="grid grid-cols-3 gap-2">
                    <Field className="gap-1">
                      <FieldLabel htmlFor={`slot-x-${slot.id}`} className="text-[11px] font-normal text-muted-foreground">Offset X</FieldLabel>
                      <Input
                        id={`slot-x-${slot.id}`}
                        type="number"
                        aria-label={`Offset X slot ${index + 1}`}
                        value={slot.offset.x}
                        onChange={(e) => updateSlot(slot.id, (s) => ({ ...s, offset: { ...s.offset, x: Number(e.target.value) } }))}
                        className="h-8 font-mono text-xs tabular-nums"
                      />
                    </Field>
                    <Field className="gap-1">
                      <FieldLabel htmlFor={`slot-y-${slot.id}`} className="text-[11px] font-normal text-muted-foreground">Offset Y</FieldLabel>
                      <Input
                        id={`slot-y-${slot.id}`}
                        type="number"
                        aria-label={`Offset Y slot ${index + 1}`}
                        value={slot.offset.y}
                        onChange={(e) => updateSlot(slot.id, (s) => ({ ...s, offset: { ...s.offset, y: Number(e.target.value) } }))}
                        className="h-8 font-mono text-xs tabular-nums"
                      />
                    </Field>
                    <Field className="gap-1">
                      <FieldLabel htmlFor={`slot-scale-${slot.id}`} className="text-[11px] font-normal text-muted-foreground">Scale</FieldLabel>
                      <Input
                        id={`slot-scale-${slot.id}`}
                        type="number"
                        aria-label={`Scale slot ${index + 1}`}
                        min={0.25}
                        max={2}
                        step={0.05}
                        value={slot.scale}
                        onChange={(e) => updateSlot(slot.id, (s) => ({ ...s, scale: Math.max(0.25, Math.min(2, Number(e.target.value))) }))}
                        className="h-8 font-mono text-xs tabular-nums"
                      />
                    </Field>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </ConsolePanel>

      <CanvasExtrasPanel config={config} onChange={updateConfig} />

      <ConsolePanel title="Album" subtitle="Canvas album played across this wall">
        <div className="flex flex-col gap-2 p-4">
          <SelectField
            label="Canvas album"
            value={layout.settings.albumId ?? ''}
            options={[{ value: '', label: 'None' }, ...canvasAlbums.map((entry) => ({ value: entry.id, label: entry.name }))]}
            onChange={(v) => onChange({ ...layout, settings: { ...layout.settings, albumId: v || null } })}
          />
          {canvasAlbums.length === 0 ? (
            <p className="text-[11px] text-muted-foreground">No canvas albums yet. Create one in the Albums tab.</p>
          ) : null}
        </div>
      </ConsolePanel>

      <ConsolePanel title="Display options" subtitle="Appearance and behaviour on the wall">
        <div className="grid gap-4 p-4 @xl:grid-cols-2">
          <div className="@xl:col-span-2">
            <ColorField label="Canvas colour" value={config.background} onChange={(v) => updateConfig({ ...config, background: v })} />
          </div>
          <SelectField label="Markers" value={config.markers} options={[
            { value: 'identify', label: 'During identification' },
            { value: 'always', label: 'Always' },
            { value: 'never', label: 'Never' },
          ]} onChange={(v) => updateConfig({ ...config, markers: v as CanvasConfig['markers'] })} />
          <SelectField label="Notifications" value={config.notifications} options={[
            { value: 'suppress', label: 'Suppress' },
            { value: 'show', label: 'Show' },
          ]} onChange={(v) => updateConfig({ ...config, notifications: v as CanvasConfig['notifications'] })} />
          <SelectField label="Night mode" value={config.nightMode} options={[
            { value: 'inherit', label: 'Inherit from frame' },
            { value: 'ignore', label: 'Ignore' },
          ]} onChange={(v) => updateConfig({ ...config, nightMode: v as CanvasConfig['nightMode'] })} />
          <SelectField label="Max FPS" value={String(config.maxFps)} options={['15', '24', '30', '60'].map((value) => ({ value, label: `${value} fps` }))} onChange={(v) => updateConfig({ ...config, maxFps: Number(v) as CanvasConfig['maxFps'] })} />
        </div>
      </ConsolePanel>

      <ConsolePanel title="Wall preview" subtitle="Live render using the console clock">
        <div className="p-4">
          <WallPreview layout={layout} frames={frameSizes} album={album ? {
            id: album.id,
            name: album.name,
            scenes: album.scenes ?? [],
            order: album.slideshow.order,
            crossfadeMs: album.slideshow.canvas?.crossfadeMs ?? 400,
          } : null} />
        </div>
      </ConsolePanel>

      <ConsolePanel
        title="Readiness"
        subtitle="Checks that gate deployment"
        meta={
          <StatusBadge tone={readyToDeploy ? 'success' : 'warning'} dot>
            {readyToDeploy ? 'Ready to deploy' : `${problemCount} to resolve`}
          </StatusBadge>
        }
      >
        {readyToDeploy ? (
          <p className="flex items-center gap-2 px-4 py-3 text-xs text-muted-foreground">
            <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden />
            Ready to deploy.
          </p>
        ) : (
          <ul className="flex list-disc flex-col gap-1 px-8 py-3 text-xs text-foreground marker:text-warning">
            {issues.map((issue) => <li key={issue.code + (issue.slotIds?.join(',') ?? '')}>{issue.message}</li>)}
            {hasEmptySlot ? <li>Assign every slot before deploying.</li> : null}
            {!hasAlbum ? <li>Choose a canvas album.</li> : null}
          </ul>
        )}
      </ConsolePanel>
    </div>
  )
}
