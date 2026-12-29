'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import type { CanvasClock } from '@/lib/canvas/clock'
import type { CanvasRenderModel } from '@/lib/canvas/render-model'
import type { NightMode } from '@/lib/types'
import { CanvasStage } from './canvas-stage'

function useMeasuredSize(ref: React.RefObject<HTMLDivElement | null>) {
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const update = () => {
      const rect = element.getBoundingClientRect()
      const next = { width: Math.round(rect.width), height: Math.round(rect.height) }
      setSize((previous) => previous.width === next.width && previous.height === next.height ? previous : next)
    }
    update()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])
  return size
}

export function CanvasOutputPreview({
  model,
  clock,
  syncedNow,
  night,
  frameId,
}: {
  model: CanvasRenderModel
  clock: CanvasClock
  syncedNow: () => number
  night: NightMode | null
  frameId: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const size = useMeasuredSize(ref)
  return (
    <div ref={ref} className="flex h-full w-full items-center justify-center overflow-hidden bg-black">
      {size.width > 0 && size.height > 0 ? (
        <CanvasStage
          model={model}
          clock={clock}
          syncedNow={syncedNow}
          night={night}
          frameId={frameId}
          viewport={size}
        />
      ) : null}
    </div>
  )
}
