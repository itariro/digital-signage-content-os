'use client'

import { useRef } from 'react'
import { X } from 'lucide-react'
import type { CanvasClock } from '@/lib/canvas/clock'
import type { CanvasRenderModel } from '@/lib/canvas/render-model'
import type { Album, DisplayDecision, LayoutSettings, NightMode, WeatherData, Widget } from '@/lib/types'
import { CanvasOutputPreview } from '@/components/frame/canvas/canvas-output-preview'
import { FrameScene } from '@/components/frame/frame-scene'
import { FrameNoticeLayer } from '@/components/notifications/frame-notice-layer'
import { useFitScale } from './canvas'
import { EditorButton } from './controls'

export type PreviewCanvas = {
  model: CanvasRenderModel
  clock: CanvasClock
  syncedNow: () => number
  night: NightMode | null
  frameId: string
  title: string
  detail?: string
}

type PreviewOverlayProps = {
  name: string
  widgets: Widget[]
  settings: LayoutSettings
  weather: WeatherData | null
  now: Date | null
  album: Album | null
  night: NightMode | null
  decision?: DisplayDecision | null
  canvas?: PreviewCanvas | null
  onClose: () => void
}

export function PreviewOverlay({ name, widgets, settings, weather, now, album, night, decision, canvas = null, onClose }: PreviewOverlayProps) {
  const ref = useRef<HTMLDivElement>(null)
  const scale = useFitScale(ref)
  const heading = canvas ? canvas.title : name
  const subtitle = canvas
    ? canvas.detail ? `Live canvas output · ${canvas.detail}` : 'Live canvas output'
    : `Live preview at ${settings.resolution.replace('x', ' × ')}${weather?.sample ? ' · sample weather' : ' · live weather'}${night ? ' · night mode' : ''}`
  return (
    <div role="dialog" aria-modal="true" aria-label={`Preview of ${heading}`} data-preview-overlay="true" className="fixed inset-0 z-50 flex flex-col bg-background">
      <div className="editor-panel flex h-12 shrink-0 items-center justify-between border-b border-border px-4">
        <div>
          <p className="text-sm font-semibold text-foreground">{heading}</p>
          <p className="text-xs text-muted-foreground">{subtitle}</p>
        </div>
        <EditorButton
          type="button"
          variant="secondary"
          autoFocus
          onClick={onClose}
          className="h-9 bg-secondary px-3 text-sm hover:bg-secondary/70"
        >
          <X className="size-4" aria-hidden />
          Close
          <kbd className="ml-1 rounded bg-card px-1.5 font-mono text-[10px] text-muted-foreground">Esc</kbd>
        </EditorButton>
      </div>
      <div ref={ref} className="flex min-h-0 flex-1 items-center justify-center">
        {canvas ? (
          <div className="h-full w-full">
            <CanvasOutputPreview
              model={canvas.model}
              clock={canvas.clock}
              syncedNow={canvas.syncedNow}
              night={canvas.night}
              frameId={canvas.frameId}
            />
          </div>
        ) : (
          <div className="overflow-hidden rounded-[18px]" style={{ boxShadow: '0 0 0 12px var(--bezel), 0 40px 100px -20px rgba(0,0,0,0.7)' }}>
            <FrameScene widgets={widgets} settings={settings} weather={weather} now={now} album={album} scale={scale} night={night} decision={decision}>
              <FrameNoticeLayer />
            </FrameScene>
          </div>
        )}
      </div>
    </div>
  )
}
