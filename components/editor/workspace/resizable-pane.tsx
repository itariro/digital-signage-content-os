'use client'

import { useCallback, useEffect, useState, type KeyboardEvent, type PointerEvent } from 'react'

export type PaneLimits = { initial: number; min: number; max: number }

const KEY_STEP = 16

export function clampPane(width: number, { min, max }: PaneLimits) {
  return Math.round(Math.min(max, Math.max(min, width)))
}

/** A pane width in pixels, remembered in this browser. */
export function usePaneWidth(storageKey: string, limits: PaneLimits) {
  const [width, setWidth] = useState(limits.initial)

  useEffect(() => {
    try {
      const saved = Number(window.localStorage.getItem(storageKey))
      if (saved > 0) setWidth(clampPane(saved, limits))
    } catch {
      // Storage can be blocked; the default width still works.
    }
  }, [storageKey, limits])

  const resize = useCallback(
    (next: number) => {
      const clamped = clampPane(next, limits)
      setWidth(clamped)
      try {
        window.localStorage.setItem(storageKey, String(clamped))
      } catch {
        // Best effort only.
      }
    },
    [storageKey, limits],
  )

  return [width, resize] as const
}

/**
 * Drag or arrow-key separator. `direction` is 1 when the pane it sizes is on the
 * left of the handle and -1 when the pane is on the right.
 */
export function ResizeHandle({
  label,
  width,
  limits,
  direction,
  onResize,
  className = '',
}: {
  label: string
  width: number
  limits: PaneLimits
  direction: 1 | -1
  onResize: (width: number) => void
  className?: string
}) {
  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return
    event.preventDefault()
    const handle = event.currentTarget
    const startX = event.clientX
    const startWidth = width
    handle.setPointerCapture(event.pointerId)
    const move = (next: globalThis.PointerEvent) => onResize(startWidth + (next.clientX - startX) * direction)
    const stop = () => {
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('lostpointercapture', stop)
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('lostpointercapture', stop)
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'ArrowLeft') onResize(width - KEY_STEP * direction)
    else if (event.key === 'ArrowRight') onResize(width + KEY_STEP * direction)
    else if (event.key === 'Home') onResize(limits.min)
    else if (event.key === 'End') onResize(limits.max)
    else return
    event.preventDefault()
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width}
      aria-valuemin={limits.min}
      aria-valuemax={limits.max}
      tabIndex={0}
      title="Drag to resize, double-click to reset"
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onDoubleClick={() => onResize(limits.initial)}
      className={`relative z-10 w-1 shrink-0 cursor-col-resize touch-none bg-border transition-colors hover:bg-primary focus-visible:bg-primary focus-visible:outline-none ${className}`}
    />
  )
}
