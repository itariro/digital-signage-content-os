'use client'

import { useEffect, useRef, useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { EditorButton, SelectField } from './controls'

export type FrameFormState = {
  id: string
  name: string
  resolutionWidth: string
  resolutionHeight: string
  screenWidthMm: string
  screenHeightMm: string
}

export function emptyFrameForm(): FrameFormState {
  return { id: '', name: '', resolutionWidth: '1920', resolutionHeight: '1080', screenWidthMm: '', screenHeightMm: '' }
}

const RESOLUTION_PRESETS = [
  { id: 'sd', label: 'SD', width: 1280, height: 720 },
  { id: 'hd', label: 'HD', width: 1920, height: 1080 },
  { id: '2k', label: '2K', width: 2560, height: 1440 },
  { id: '4k', label: '4K', width: 3840, height: 2160 },
] as const

type Orientation = 'landscape' | 'portrait'

function getResolutionSelection(value: FrameFormState) {
  const width = Number(value.resolutionWidth)
  const height = Number(value.resolutionHeight)
  const orientation: Orientation = height > width ? 'portrait' : 'landscape'
  const landscapeWidth = orientation === 'portrait' ? height : width
  const landscapeHeight = orientation === 'portrait' ? width : height
  const preset = RESOLUTION_PRESETS.find(
    (item) => item.width === landscapeWidth && item.height === landscapeHeight,
  )
  return { orientation, preset, value: preset?.id ?? 'custom' }
}

export function FrameFormDialog({
  open,
  value,
  existingFrame,
  message,
  busy,
  onOpenChange,
  onChange,
  onSave,
}: {
  open: boolean
  value: FrameFormState
  existingFrame: boolean
  message: string
  busy: boolean
  onOpenChange: (open: boolean) => void
  onChange: (value: FrameFormState) => void
  onSave: () => void
}) {
  const resolution = getResolutionSelection(value)
  const [customMode, setCustomMode] = useState(!resolution.preset)
  const previousOpen = useRef(open)

  useEffect(() => {
    if (open && !previousOpen.current) setCustomMode(!getResolutionSelection(value).preset)
    previousOpen.current = open
  }, [open, value])

  function setPreset(presetId: string, orientation = resolution.orientation) {
    const preset = RESOLUTION_PRESETS.find((item) => item.id === presetId)
    if (!preset) return
    onChange({
      ...value,
      resolutionWidth: String(orientation === 'portrait' ? preset.height : preset.width),
      resolutionHeight: String(orientation === 'portrait' ? preset.width : preset.height),
    })
  }

  function selectResolution(presetId: string) {
    if (presetId === 'custom') {
      setCustomMode(true)
      return
    }
    setCustomMode(false)
    setPreset(presetId)
  }

  function setOrientation(next: Orientation) {
    if (next === resolution.orientation) return
    if (!customMode && resolution.preset) {
      setPreset(resolution.preset.id, next)
      return
    }
    onChange({
      ...value,
      resolutionWidth: value.resolutionHeight,
      resolutionHeight: value.resolutionWidth,
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] w-[min(32rem,calc(100vw-2rem))] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{existingFrame ? 'Edit frame' : 'Add virtual frame'}</DialogTitle>
          <DialogDescription>
            {existingFrame ? 'Update this frame’s display details.' : 'Create a virtual frame for a display endpoint.'}
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            onSave()
          }}
        >
          <FieldGroup className="gap-4">
            <Field className="gap-1">
              <FieldLabel htmlFor="frame-name">Name</FieldLabel>
              <Input
                id="frame-name"
                name="name"
                autoFocus
                required
                value={value.name}
                onChange={(event) => onChange({ ...value, name: event.target.value })}
              />
            </Field>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Field className="gap-1">
                <FieldLabel htmlFor="frame-id">Frame ID</FieldLabel>
                <Input
                  id="frame-id"
                  name="id"
                  autoCapitalize="none"
                  autoCorrect="off"
                  required
                  disabled={existingFrame}
                  value={value.id}
                  onChange={(event) => onChange({ ...value, id: event.target.value })}
                  placeholder="kitchen-display"
                />
              </Field>
            </div>
            <Field className="gap-2">
              <FieldLabel>Resolution</FieldLabel>
              <ToggleGroup
                aria-label="Resolution"
                value={[customMode ? 'custom' : resolution.value]}
                onValueChange={(next) => next[0] && selectResolution(next[0])}
                variant="outline"
                spacing={1}
                className="grid w-full grid-cols-2 sm:grid-cols-5"
              >
                {RESOLUTION_PRESETS.map((preset) => (
                  <ToggleGroupItem
                    key={preset.id}
                    value={preset.id}
                    aria-label={`${preset.label} ${preset.width} × ${preset.height}`}
                    className="h-14 min-w-0 flex-col gap-0.5 px-1"
                  >
                    <span className="text-sm font-semibold">{preset.label}</span>
                    <span className="text-[10px] text-muted-foreground">
                      {preset.width} × {preset.height}
                    </span>
                  </ToggleGroupItem>
                ))}
                <ToggleGroupItem
                  value="custom"
                  aria-label={`Custom ${value.resolutionWidth} × ${value.resolutionHeight}`}
                  className="h-14 min-w-0 flex-col gap-0.5 px-1"
                >
                  <span className="text-sm font-semibold">Custom</span>
                  <span className="text-[10px] text-muted-foreground">
                    {value.resolutionWidth} × {value.resolutionHeight}
                  </span>
                </ToggleGroupItem>
              </ToggleGroup>
              {customMode ? (
                <div className="grid grid-cols-2 gap-2">
                  <Field className="gap-1">
                    <FieldLabel htmlFor="frame-resolution-width">Width (px)</FieldLabel>
                    <Input
                      id="frame-resolution-width"
                      type="number"
                      min={1}
                      inputMode="numeric"
                      required
                      value={value.resolutionWidth}
                      onChange={(event) => onChange({ ...value, resolutionWidth: event.target.value })}
                    />
                  </Field>
                  <Field className="gap-1">
                    <FieldLabel htmlFor="frame-resolution-height">Height (px)</FieldLabel>
                    <Input
                      id="frame-resolution-height"
                      type="number"
                      min={1}
                      inputMode="numeric"
                      required
                      value={value.resolutionHeight}
                      onChange={(event) => onChange({ ...value, resolutionHeight: event.target.value })}
                    />
                  </Field>
                </div>
              ) : null}
              <FieldDescription>
                {customMode
                  ? 'Enter the display width and height in pixels.'
                  : 'Choose a standard size, then set the display orientation.'}
              </FieldDescription>
            </Field>
            <SelectField
              label="Orientation"
              value={resolution.orientation}
              options={[
                { value: 'landscape', label: 'Landscape' },
                { value: 'portrait', label: 'Portrait' },
              ]}
              onChange={(next) => setOrientation(next === 'portrait' ? 'portrait' : 'landscape')}
            />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Field className="gap-1">
                <FieldLabel htmlFor="frame-screen-width">Screen width (mm)</FieldLabel>
                <Input
                  id="frame-screen-width"
                  name="screenWidthMm"
                  inputMode="numeric"
                  value={value.screenWidthMm}
                  onChange={(event) => onChange({ ...value, screenWidthMm: event.target.value })}
                  placeholder="Optional"
                />
              </Field>
              <Field className="gap-1">
                <FieldLabel htmlFor="frame-screen-height">Screen height (mm)</FieldLabel>
                <Input
                  id="frame-screen-height"
                  name="screenHeightMm"
                  inputMode="numeric"
                  value={value.screenHeightMm}
                  onChange={(event) => onChange({ ...value, screenHeightMm: event.target.value })}
                  placeholder="Optional"
                />
              </Field>
            </div>
            {message && <FieldError>{message}</FieldError>}
            <div className="flex justify-end gap-2">
              <EditorButton type="button" variant="quiet" className="min-h-10 px-3 text-xs text-muted-foreground" onClick={() => onOpenChange(false)}>
                Cancel
              </EditorButton>
              <EditorButton type="submit" variant="primary" className="min-h-10 px-3 text-xs font-semibold" disabled={busy}>
                {busy ? 'Saving…' : existingFrame ? 'Save changes' : 'Add virtual frame'}
              </EditorButton>
            </div>
          </FieldGroup>
        </form>
      </DialogContent>
    </Dialog>
  )
}
