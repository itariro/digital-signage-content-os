'use client'

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { IconButton } from './controls'

export type DrawerSize = 'compact' | 'medium' | 'large' | 'extra-large' | 'full' | 'custom'

export interface EditorDrawerConfig {
  size?: DrawerSize
  width?: number | string
  minWidth?: number | string
  maxWidth?: number | string
  fullHeight?: boolean
  resizable?: boolean
  showOverlay?: boolean
}

export const DRAWER_SIZE_DEFAULTS: Record<Exclude<DrawerSize, 'custom'>, string> = {
  compact: '420px',
  medium: '560px',
  large: '720px',
  'extra-large': '960px',
  full: '100%',
}

const DEFAULT_DRAWER_WIDTH = '420px'
const DEFAULT_DRAWER_MIN_WIDTH = '320px'
const DEFAULT_DRAWER_MAX_WIDTH = '100%'
const KEYBOARD_RESIZE_STEP = 16
const KEYBOARD_RESIZE_LARGE_STEP = 64
const COMPACT_DRAWER_QUERY = '(max-width: 639px)'

/** Below 640px the stylesheet forces full width, so resizing must not persist a width. */
function isCompactDrawerViewport(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia(COMPACT_DRAWER_QUERY).matches
}

export function cssLength(value: number | string | undefined, fallback: string): string {
  if (value == null) return fallback
  if (typeof value === 'number') return `${Math.max(0, value)}px`
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : fallback
}

export function drawerWidthFor(config: EditorDrawerConfig = {}): string {
  if (config.width != null) return cssLength(config.width, DEFAULT_DRAWER_WIDTH)
  if (config.size && config.size !== 'custom') return DRAWER_SIZE_DEFAULTS[config.size]
  return DEFAULT_DRAWER_WIDTH
}

export function drawerMinWidthFor(config: EditorDrawerConfig = {}): string {
  return cssLength(config.minWidth, DEFAULT_DRAWER_MIN_WIDTH)
}

export function drawerMaxWidthFor(config: EditorDrawerConfig = {}): string {
  return cssLength(config.maxWidth, DEFAULT_DRAWER_MAX_WIDTH)
}

/** Resolve a CSS length to pixels against the space the drawer can occupy. */
function pixelLength(value: string, available: number, fallback: number): number {
  const match = /^(-?\d*\.?\d+)(px|%|vw)?$/.exec(value.trim())
  if (!match) return fallback
  const amount = Number(match[1])
  if (!Number.isFinite(amount)) return fallback
  switch (match[2]) {
    case '%':
      return (amount / 100) * available
    case 'vw':
      return (amount / 100) * (typeof window === 'undefined' ? available : window.innerWidth)
    default:
      return amount
  }
}

export function clampDrawerWidth(next: number, config: EditorDrawerConfig = {}, available: number): number {
  const safeAvailable = Math.max(0, available)
  const min = Math.min(pixelLength(drawerMinWidthFor(config), safeAvailable, 320), safeAvailable)
  const parsedMax = pixelLength(drawerMaxWidthFor(config), safeAvailable, safeAvailable)
  const max = Math.min(Math.max(min, parsedMax), safeAvailable)
  return Math.round(Math.min(max, Math.max(min, next)))
}

function availableDrawerWidth(root: HTMLElement | null): number {
  const parentWidth = root?.parentElement?.getBoundingClientRect().width ?? 0
  if (parentWidth > 0) return parentWidth
  return typeof window === 'undefined' ? 0 : window.innerWidth
}

export function EditorDrawer({
  id,
  title,
  open,
  onClose,
  config = {},
  drawerKey,
  className,
  children,
}: {
  id: string
  title: string
  open: boolean
  onClose: () => void
  config?: EditorDrawerConfig
  drawerKey?: string
  className?: string
  children: ReactNode
}) {
  const titleId = `${id}-title`
  const rootRef = useRef<HTMLElement>(null)
  const [widths, setWidths] = useState<Record<string, number>>({})
  const [dragging, setDragging] = useState(false)
  const [renderedWidth, setRenderedWidth] = useState<number | null>(null)
  const [mounted, setMounted] = useState(false)
  const dragRef = useRef<{ pointerId: number; startX: number; startWidth: number } | null>(null)
  const bodyStyleRef = useRef<{ userSelect: string; cursor: string } | null>(null)

  const storageKey = drawerKey ?? id
  const customWidth = widths[storageKey] ?? null
  const resizable = Boolean(config.resizable)
  const fullHeight = config.fullHeight !== false
  const width = customWidth != null ? `${customWidth}px` : drawerWidthFor(config)
  const minWidth = drawerMinWidthFor(config)
  const maxWidth = drawerMaxWidthFor(config)

  const endDrag = useCallback(() => {
    dragRef.current = null
    setDragging(false)
    if (bodyStyleRef.current && typeof document !== 'undefined') {
      document.body.style.userSelect = bodyStyleRef.current.userSelect
      document.body.style.cursor = bodyStyleRef.current.cursor
      bodyStyleRef.current = null
    }
  }, [])

  // Reset body styles if the drawer unmounts mid-drag.
  useEffect(() => endDrag, [endDrag])

  // Closing the drawer unmounts the resize handle before pointerup fires, so
  // release the drag lock here instead of waiting for the handle's cleanup.
  useEffect(() => {
    if (!open) endDrag()
  }, [open, endDrag])

  useEffect(() => {
    setMounted(true)
  }, [])

  const currentPixelWidth = useCallback(() => {
    const measured = rootRef.current?.getBoundingClientRect().width ?? 0
    if (measured > 0) return measured
    const available = availableDrawerWidth(rootRef.current) || 1024
    return customWidth ?? pixelLength(width, available, 420)
  }, [customWidth, width])

  const applyWidth = useCallback(
    (next: number) => {
      const available = availableDrawerWidth(rootRef.current) || 1024
      const clamped = clampDrawerWidth(next, config, available)
      setWidths((prev) => (prev[storageKey] === clamped ? prev : { ...prev, [storageKey]: clamped }))
      setRenderedWidth(clamped)
    },
    [config, storageKey],
  )

  useEffect(() => {
    if (!open || !resizable) return
    const element = rootRef.current
    if (!element) return
    const update = () => {
      const measured = element.getBoundingClientRect().width
      if (measured > 0) setRenderedWidth(Math.round(measured))
    }
    update()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [open, resizable, width, minWidth, maxWidth])

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (isCompactDrawerViewport()) return
    if (event.pointerType === 'mouse' && event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    // preventDefault stops the native focus move; focus explicitly so the same
    // handle can be adjusted from the keyboard right after a drag or click.
    event.currentTarget.focus()
    dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startWidth: currentPixelWidth() }
    setDragging(true)
    if (typeof document !== 'undefined') {
      bodyStyleRef.current = { userSelect: document.body.style.userSelect, cursor: document.body.style.cursor }
      document.body.style.userSelect = 'none'
      document.body.style.cursor = 'col-resize'
    }
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // Pointer capture is unavailable in some test environments.
    }
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    applyWidth(drag.startWidth + (drag.startX - event.clientX))
  }

  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    if (dragRef.current?.pointerId !== event.pointerId) return
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      // Ignore release failures; drag state is cleared below.
    }
    endDrag()
  }

  function onResizeKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    if (isCompactDrawerViewport()) return
    event.preventDefault()
    event.stopPropagation()
    const available = availableDrawerWidth(rootRef.current) || 1024
    const step = event.shiftKey ? KEYBOARD_RESIZE_LARGE_STEP : KEYBOARD_RESIZE_STEP
    if (event.key === 'Home') {
      applyWidth(clampDrawerWidth(0, config, available))
      return
    }
    if (event.key === 'End') {
      applyWidth(clampDrawerWidth(available, config, available))
      return
    }
    const next = event.key === 'ArrowLeft' ? currentPixelWidth() + step : currentPixelWidth() - step
    applyWidth(next)
  }

  const style = {
    '--drawer-width': width,
    '--drawer-min-width': minWidth,
    '--drawer-max-width': maxWidth,
  } as CSSProperties

  // Viewport-relative ARIA bounds are resolved after mount so server and client
  // markup match during hydration.
  const available = mounted ? availableDrawerWidth(rootRef.current) || window.innerWidth : 0
  const minPx = mounted ? Math.round(clampDrawerWidth(0, config, available)) : undefined
  const maxPx = mounted ? Math.round(clampDrawerWidth(available, config, available)) : undefined
  const nowPx = renderedWidth ?? customWidth ?? undefined

  return (
    <>
      {open && config.showOverlay ? (
        <div aria-hidden="true" className="absolute inset-0 z-10 bg-black/40" onClick={onClose} />
      ) : null}
      <section
        id={id}
        ref={rootRef}
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        className={cn(
          'editor-panel editor-drawer absolute right-0 z-20 flex-col overflow-hidden border-l border-border shadow-xl',
          fullHeight ? 'inset-y-0' : 'top-2 bottom-2 rounded-l-lg',
          open ? 'flex' : 'hidden',
          className,
        )}
        style={style}
      >
        {resizable && open ? (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label={`Resize ${title} panel`}
            aria-valuemin={minPx}
            aria-valuemax={maxPx}
            aria-valuenow={nowPx}
            aria-valuetext={nowPx != null ? `${nowPx} pixels wide` : undefined}
            tabIndex={0}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onKeyDown={onResizeKeyDown}
            className={cn(
              'group absolute inset-y-0 left-0 z-30 hidden w-2.5 touch-none cursor-col-resize items-center justify-center outline-none focus-visible:bg-primary/25 sm:flex',
              dragging ? 'bg-primary/25' : 'hover:bg-primary/10',
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                'h-10 w-1 rounded-full bg-border transition-colors group-hover:bg-primary group-focus-visible:bg-primary',
                dragging && 'bg-primary',
              )}
            />
          </div>
        ) : null}
        <header className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border px-3">
          <h2 id={titleId} className="truncate text-base font-semibold tracking-tight">
            {title}
          </h2>
          <IconButton label={`Close ${title} panel`} onClick={onClose}>
            <X className="size-4" aria-hidden />
          </IconButton>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
      </section>
    </>
  )
}
