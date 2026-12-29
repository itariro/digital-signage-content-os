'use client'

import { useState } from 'react'
import type { CanvasConfig } from '@/lib/types'
import { Badge } from '@/components/ui/badge'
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

type Props = {
  config: CanvasConfig
  onChange: (config: CanvasConfig) => void
}

const BEZEL_OPTIONS = [
  { value: 'show', label: 'Show gap' },
  { value: 'hide', label: 'Hide gap' },
  { value: 'collapse', label: 'Collapse gap' },
]

const UNIT_OPTIONS = [
  { value: 'pixels', label: 'Canvas pixels' },
  { value: 'physical', label: 'Millimetres' },
]

const ROTATION_OPTIONS = ['0', '90', '180', '270'].map((value) => ({ value, label: `${value}°` }))

export function CanvasExtrasPanel({ config, onChange }: Props) {
  const [assetRef, setAssetRef] = useState('')

  async function upload(file: File) {
    const form = new FormData()
    form.set('file', file)
    const response = await fetch('/api/canvas/assets', { method: 'POST', body: form })
    if (!response.ok) return
    const body = (await response.json()) as { ref: string }
    setAssetRef(body.ref)
  }

  function patch(next: Partial<CanvasConfig>) {
    onChange({ ...config, ...next })
  }

  return (
    <ConsolePanel title="Canvas extras" subtitle="Bezels, physical screen size, rotation, and gallery uploads">
      <div className="grid gap-4 p-4 @xl:grid-cols-2">
        <Field className="gap-1">
          <FieldLabel htmlFor="canvas-bezel-mode">Bezel mode</FieldLabel>
          <Select
            items={BEZEL_OPTIONS}
            value={config.bezelMode ?? 'show'}
            onValueChange={(next) => next !== null && patch({ bezelMode: String(next) as CanvasConfig['bezelMode'] })}
          >
            <SelectTrigger id="canvas-bezel-mode" className="h-9 w-full text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>
              <SelectGroup>
                {BEZEL_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>

        <Field className="gap-1">
          <FieldLabel htmlFor="canvas-gap-units">Gap units</FieldLabel>
          <Select
            items={UNIT_OPTIONS}
            value={config.unitMode ?? 'pixels'}
            onValueChange={(next) => next !== null && patch({ unitMode: String(next) as CanvasConfig['unitMode'] })}
          >
            <SelectTrigger id="canvas-gap-units" className="h-9 w-full text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>
              <SelectGroup>
                {UNIT_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>

        <Field className="gap-1">
          <FieldLabel htmlFor="canvas-screen-width">Screen width (mm)</FieldLabel>
          <Input
            id="canvas-screen-width"
            type="number"
            min={1}
            value={config.screenWidthMm ?? ''}
            onChange={(event) => patch({ screenWidthMm: Number(event.target.value) || undefined })}
            className="h-9 font-mono text-xs tabular-nums"
          />
        </Field>
        <Field className="gap-1">
          <FieldLabel htmlFor="canvas-screen-height">Screen height (mm)</FieldLabel>
          <Input
            id="canvas-screen-height"
            type="number"
            min={1}
            value={config.screenHeightMm ?? ''}
            onChange={(event) => patch({ screenHeightMm: Number(event.target.value) || undefined })}
            className="h-9 font-mono text-xs tabular-nums"
          />
        </Field>

        {config.slots.length > 0 && (
          <div className="flex flex-col gap-3 @xl:col-span-2">
            <h4 className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Slot rotation</h4>
            <div className="grid gap-3 @xl:grid-cols-2">
              {config.slots.map((slot, index) => (
                <Field key={slot.id} className="gap-1">
                  <FieldLabel htmlFor={`canvas-rotation-${slot.id}`}>{`Rotation for slot ${index + 1}`}</FieldLabel>
                  <Select
                    items={ROTATION_OPTIONS}
                    value={String(slot.rotation ?? 0)}
                    onValueChange={(next) => {
                      if (next === null) return
                      const rotation = Number(next) as 0 | 90 | 180 | 270
                      const slots = config.slots.map((entry) => entry.id === slot.id ? { ...entry, rotation } : entry)
                      patch({ slots })
                    }}
                  >
                    <SelectTrigger id={`canvas-rotation-${slot.id}`} className="h-9 w-full text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent alignItemWithTrigger={false}>
                      <SelectGroup>
                        {ROTATION_OPTIONS.map((option) => (
                          <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
              ))}
            </div>
          </div>
        )}

        <Field className="gap-1 @xl:col-span-2">
          <FieldLabel htmlFor="canvas-gallery-image">Upload gallery image</FieldLabel>
          <Input
            id="canvas-gallery-image"
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) void upload(file)
            }}
            className="h-9 text-xs text-muted-foreground file:mr-2 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-foreground"
          />
          <output aria-live="polite" className="mt-1 block">
            {assetRef ? (
              <Badge variant="secondary" className="max-w-full truncate font-mono text-[11px]">{assetRef}</Badge>
            ) : (
              <span className="text-[11px] text-muted-foreground">Refs start with canvas-asset:</span>
            )}
          </output>
        </Field>
      </div>
    </ConsolePanel>
  )
}
