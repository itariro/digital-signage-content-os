'use client'

import { useEffect, useRef, useState } from 'react'
import { FrameScene } from '@/components/frame/frame-scene'
import { resolveDisplay, clockParts } from '@/lib/schedule'
import { FRAME_HEIGHT, FRAME_WIDTH, type FrameStore } from '@/lib/types'
import { useWeather } from '@/hooks/use-frame-store'

const FALLBACK_WEATHER = { lat: 0, lon: 0, units: 'metric' as const }

/**
 * The frame's own layout, scaled to fit the pane. `showingId` is the layout the
 * server says is on screen (experiences can override the schedule); without it
 * the schedule and fallback decide.
 */
export function FramePreview({
  store,
  now,
  timezone,
  showingId,
}: {
  store: FrameStore
  now: Date | null
  timezone?: string
  showingId?: string | null
}) {
  const boxRef = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0)
  const resolved = now ? resolveDisplay(store, clockParts(now, timezone)) : null
  const layout =
    store.layouts.find((entry) => entry.id === showingId) ??
    resolved?.layout ?? store.layouts.find((entry) => entry.id === store.activeId) ?? store.layouts[0] ?? null
  const weather = useWeather(layout?.settings ?? FALLBACK_WEATHER)
  const album = store.albums.find((entry) => entry.id === layout?.settings.albumId) ?? null

  useEffect(() => {
    const box = boxRef.current
    if (!box || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setScale(Math.min(width / FRAME_WIDTH, height / FRAME_HEIGHT))
    })
    observer.observe(box)
    return () => observer.disconnect()
  }, [layout?.id])

  if (!layout) return <p className="p-4 text-sm text-muted-foreground">This frame has no layout to preview.</p>
  const night = resolved?.night ? store.schedule.night : null

  return (
    <figure className="flex min-h-0 flex-1 flex-col items-center gap-2">
      <div ref={boxRef} className="flex min-h-0 w-full flex-1 items-center justify-center">
        {scale > 0 && (
          <div className="overflow-hidden rounded-lg shadow-lg ring-4 ring-[var(--bezel)]">
            <FrameScene widgets={layout.widgets} settings={layout.settings} album={album} weather={weather} now={now} scale={scale} night={night} />
          </div>
        )}
      </div>
      <figcaption className="text-xs text-muted-foreground">
        Preview of <span className="font-medium text-foreground">{layout.name}</span>
      </figcaption>
    </figure>
  )
}
