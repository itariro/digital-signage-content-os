'use client'

import { useEffect, useRef, useState } from 'react'
import { CanvasOutputPreview } from '@/components/frame/canvas/canvas-output-preview'
import { FrameScene } from '@/components/frame/frame-scene'
import { useCanvasOutput } from '@/hooks/use-canvas-output'
import { resolveDisplay, clockParts } from '@/lib/schedule'
import { liveCanvasOutput, summarizeFrameOutput } from '@/lib/frame-output'
import { resolveFrameViewport } from '@/lib/frame-viewport'
import { googleFontHref } from '@/lib/fonts'
import type { Frame } from '@/lib/frame-directory'
import { FRAME_HEIGHT, FRAME_WIDTH, type FrameStore } from '@/lib/types'
import { useWeather } from '@/hooks/use-frame-store'

const FALLBACK_WEATHER = { lat: 0, lon: 0, units: 'metric' as const }

export function FramePreview({
  frame,
  store,
  now,
  timezone,
  showingId,
}: {
  frame: Frame
  store: FrameStore
  now: Date | null
  timezone?: string
  showingId?: string | null
}) {
  const boxRef = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ width: 0, height: 0 })
  const canvasOutput = useCanvasOutput(frame.id)
  const canvasNow = canvasOutput.syncedNow()
  const localNow = now?.getTime() ?? Date.now()
  const output = canvasOutput.snapshot
    ? summarizeFrameOutput(
        store,
        canvasOutput.snapshot.state,
        canvasNow,
        localNow,
        showingId ? { localLayoutId: showingId } : undefined,
      )
    : frame.output ?? summarizeFrameOutput(
        store,
        null,
        canvasNow,
        localNow,
        showingId ? { localLayoutId: showingId } : undefined,
      )
  const liveOutput = liveCanvasOutput(output, canvasOutput.model, canvasNow)
  const showCanvas =
    liveOutput?.mode === 'canvas' ||
    liveOutput?.mode === 'identify' ||
    (output.mode === 'scheduled' && output.preRoll) ||
    (!canvasOutput.snapshot && (frame.output?.mode === 'canvas' || frame.output?.mode === 'identify'))
  const localResolved = now ? resolveDisplay(store, clockParts(now, timezone)) : null
  const layoutId = output.mode === 'local' ? output.layoutId : showingId
  const layout =
    store.layouts.find((entry) => entry.id === layoutId) ??
    localResolved?.layout ?? store.layouts.find((entry) => entry.id === store.activeId) ?? store.layouts[0] ?? null
  const weather = useWeather(layout?.settings ?? FALLBACK_WEATHER)
  const album = store.albums.find((entry) => entry.id === layout?.settings.albumId) ?? null
  const landscape = frame.resolutionWidth > frame.resolutionHeight
  const viewport = resolveFrameViewport(box.width, box.height, landscape)
  const scale = viewport.scale
  const resolution = `${frame.resolutionWidth} × ${frame.resolutionHeight} px`
  const canvasResolved = now
    ? resolveDisplay(store, clockParts(new Date(canvasNow), timezone))
    : localResolved
  const canvasNight = canvasOutput.model?.takeover?.deployment.config.nightMode === 'inherit' && canvasResolved?.night
    ? store.schedule.night
    : null
  const night = showCanvas ? canvasNight : localResolved?.night ? store.schedule.night : null

  useEffect(() => {
    const boxElement = boxRef.current
    if (!boxElement || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setBox((current) => (
        current.width === width && current.height === height ? current : { width, height }
      ))
    })
    observer.observe(boxElement)
    return () => observer.disconnect()
  }, [landscape, layout?.id])

  const canvasLabel =
    liveOutput?.canvasName ??
    output.canvasName ??
    (liveOutput?.mode === 'identify' ? 'Canvas identification' : 'Canvas')

  return (
    <>
      {(store.customFonts ?? []).map((family) => (
        <link key={family} rel="stylesheet" href={googleFontHref(family)} precedence="default" />
      ))}
      <figure
        data-orientation={landscape ? 'landscape' : 'portrait'}
        className="flex min-h-0 flex-1 flex-col items-center gap-2"
      >
      <div ref={boxRef} className="flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden">
        {showCanvas ? (
          canvasOutput.model ? (
            <div className="flex h-full min-h-0 w-full flex-col items-center gap-2">
              {canvasOutput.error ? (
                <p role="alert" className="max-w-md px-4 text-center text-xs text-destructive">
                  Could not refresh the live canvas preview: {canvasOutput.error}. Showing the last known state.
                </p>
              ) : null}
              <div className="min-h-0 w-full flex-1 overflow-hidden rounded-lg shadow-lg ring-4 ring-[var(--bezel)]">
                <CanvasOutputPreview
                  model={canvasOutput.model}
                  clock={canvasOutput.clock}
                  syncedNow={canvasOutput.syncedNow}
                  night={night}
                  frameId={frame.id}
                />
              </div>
            </div>
          ) : (
            <p className="max-w-sm px-4 text-center text-xs text-muted-foreground" role={canvasOutput.error ? 'alert' : 'status'}>
              {canvasOutput.error
                ? `Could not load the live canvas preview: ${canvasOutput.error}`
                : canvasOutput.loading
                  ? 'Loading the live canvas preview…'
                  : 'The live canvas preview is not available.'}
            </p>
          )
        ) : layout && scale > 0 ? (
          <div
            className="relative overflow-hidden rounded-lg shadow-lg ring-4 ring-[var(--bezel)]"
            style={{
              width: viewport.width,
              height: viewport.height,
            }}
          >
            <div
              className="absolute left-1/2 top-1/2"
              style={{
                width: FRAME_WIDTH * scale,
                height: FRAME_HEIGHT * scale,
                transform: `translate(-50%, -50%)${landscape ? ' rotate(90deg)' : ''}`,
                transformOrigin: 'center',
              }}
            >
              <FrameScene
                widgets={layout.widgets}
                settings={layout.settings}
                album={album}
                weather={weather}
                now={now}
                scale={scale}
                night={night}
              />
            </div>
          </div>
        ) : layout ? null : (
          <p className="p-4 text-sm text-muted-foreground">This frame has no layout to preview.</p>
        )}
      </div>
      <figcaption className="flex flex-wrap items-center justify-center gap-x-2 text-xs text-muted-foreground">
        {showCanvas ? (
          <>
            <span>
              {canvasOutput.error ? 'Last known output on ' : 'Now playing '}
              <span className="font-medium text-foreground">{canvasLabel}</span>
            </span>
            {canvasOutput.error ? <span className="text-destructive">Preview may be stale or offline</span> : null}
            {liveOutput?.count ? <span>Slot {liveOutput.marker ?? 1} of {liveOutput.count}</span> : null}
          </>
        ) : (
          <span>
            Now playing <span className="font-medium text-foreground">{layout?.name ?? 'No layout'}</span>
          </span>
        )}
        <span aria-label={`${landscape ? 'Landscape' : 'Portrait'} orientation, ${resolution}`}>
          {landscape ? 'Landscape' : 'Portrait'} · {resolution}
        </span>
        </figcaption>
      </figure>
    </>
  )
}
