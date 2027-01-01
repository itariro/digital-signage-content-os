'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { mutate } from 'swr'
import { toast } from 'sonner'
import type { FrameStore } from '@/lib/types'
import { consoleViewHref, editorEntry, toConsoleView, type ConsoleView } from '@/lib/console/view'
import { OPERATOR_REQUEST_HEADER } from '@/lib/operator-request'
import { Editor } from './editor'
import { useAlertConfirmation } from '@/components/ui/use-alert-confirmation'

type ConsoleAppProps = {
  initialStore: FrameStore
  initialView: ConsoleView
  canManageFrames: boolean
  clerkEnabled: boolean
}

const HISTORY_INDEX_KEY = '__muralConsoleIndex'

function storeUrl(frameId?: string) {
  return frameId ? `/api/store?frame=${encodeURIComponent(frameId)}` : '/api/store'
}

function readHistoryIndex(): number | null {
  if (typeof window === 'undefined') return null
  const state = window.history.state as Record<string, unknown> | null
  const value = state?.[HISTORY_INDEX_KEY]
  return typeof value === 'number' && Number.isInteger(value) ? value : null
}

/**
 * Switches between the workspace and frame editors inside one document. The URL
 * stays shareable through the History API, and the current view stays on screen
 * until the next frame's content has arrived, so nothing reloads or flashes.
 */
export function ConsoleApp({ initialStore, initialView, canManageFrames, clerkEnabled }: ConsoleAppProps) {
  const [screen, setScreen] = useState({ view: initialView, store: initialStore })
  const [loading, setLoading] = useState(false)
  const dirtyRef = useRef(false)
  const editVersionRef = useRef(0)
  const requestRef = useRef(0)
  const hrefRef = useRef(consoleViewHref(initialView))
  const historyIndexRef = useRef(0)
  const { requestConfirmation, confirmationDialog } = useAlertConfirmation()

  useEffect(() => {
    const current = readHistoryIndex()
    if (current === null) {
      const existing = window.history.state && typeof window.history.state === 'object'
        ? window.history.state as Record<string, unknown>
        : {}
      window.history.replaceState({ ...existing, [HISTORY_INDEX_KEY]: historyIndexRef.current }, '')
    } else {
      historyIndexRef.current = current
    }
  }, [])

  const onDirtyChange = useCallback((dirty: boolean, version: number) => {
    dirtyRef.current = dirty
    editVersionRef.current = version
  }, [])

  const restoreHistory = useCallback((targetIndex?: number, fromIndex?: number) => {
    if (targetIndex === undefined || fromIndex === undefined) return
    const delta = fromIndex - targetIndex
    if (delta !== 0) window.history.go(delta)
  }, [])

  const commitLoaded = useCallback((
    view: ConsoleView,
    store: FrameStore,
    href: string,
    history: 'push' | 'pop',
    targetIndex?: number,
  ) => {
    if (history === 'push') {
      const currentIndex = readHistoryIndex() ?? historyIndexRef.current
      const nextIndex = currentIndex + 1
      window.history.pushState({ [HISTORY_INDEX_KEY]: nextIndex }, '', href)
      historyIndexRef.current = nextIndex
    } else if (targetIndex !== undefined) {
      historyIndexRef.current = targetIndex
    }
    hrefRef.current = href
    dirtyRef.current = false
    editVersionRef.current = 0
    setScreen({ view, store })
    setLoading(false)
  }, [])

  const applyLoaded = useCallback(async (
    request: number,
    view: ConsoleView,
    store: FrameStore,
    href: string,
    history: 'push' | 'pop',
    targetIndex?: number,
  ) => {
    const url = storeUrl(view.frameId)
    await mutate(url, store, { revalidate: false })
    if (request !== requestRef.current) return
    commitLoaded(view, store, href, history, targetIndex)
  }, [commitLoaded])

  const loadView = useCallback(async (
    view: ConsoleView,
    history: 'push' | 'pop',
    targetIndex?: number,
    fromIndex?: number,
  ) => {
    const href = consoleViewHref(view)
    if (href === hrefRef.current) {
      requestRef.current += 1
      if (targetIndex !== undefined) historyIndexRef.current = targetIndex
      setLoading(false)
      return
    }
    const request = ++requestRef.current
    const startVersion = editVersionRef.current
    setLoading(true)
    try {
      const url = storeUrl(view.frameId)
      const response = await fetch(url, {
        credentials: 'include',
        cache: 'no-store',
        headers: { [OPERATOR_REQUEST_HEADER]: '1' },
      })
      if (!response.ok) throw new Error(`Could not open that frame (HTTP ${response.status})`)
      const store = (await response.json()) as FrameStore
      if (request !== requestRef.current) return
      if (dirtyRef.current && editVersionRef.current !== startVersion) {
        requestConfirmation({
          title: 'Discard unsaved changes?',
          description: 'This layout changed while the next frame was loading. Discard those changes to continue.',
          confirmLabel: 'Discard changes',
          onConfirm: () => {
            if (request !== requestRef.current) return
            void applyLoaded(request, view, store, href, history, targetIndex)
          },
          onCancel: () => {
            if (request !== requestRef.current) return
            requestRef.current += 1
            setLoading(false)
            if (history === 'pop') restoreHistory(targetIndex, fromIndex)
          },
        })
        return
      }
      await applyLoaded(request, view, store, href, history, targetIndex)
    } catch (error) {
      if (request !== requestRef.current) return
      if (history === 'pop') restoreHistory(targetIndex, fromIndex)
      toast.error(error instanceof Error ? error.message : 'Could not open that frame')
    } finally {
      if (request === requestRef.current) setLoading(false)
    }
  }, [applyLoaded, requestConfirmation, restoreHistory])

  const navigate = useCallback((
    view: ConsoleView,
    history: 'push' | 'pop' = 'push',
    targetIndex?: number,
    fromIndex?: number,
  ) => {
    const href = consoleViewHref(view)
    if (href === hrefRef.current) {
      requestRef.current += 1
      if (targetIndex !== undefined) historyIndexRef.current = targetIndex
      setLoading(false)
      return
    }
    if (dirtyRef.current) {
      requestConfirmation({
        title: 'Discard unsaved changes?',
        description: 'Your current layout has unsaved changes. Discard them to continue.',
        confirmLabel: 'Discard changes',
        onConfirm: () => loadView(view, history, targetIndex, fromIndex),
        onCancel: () => {
          if (history === 'pop') restoreHistory(targetIndex, fromIndex)
        },
      })
      return
    }
    void loadView(view, history, targetIndex, fromIndex)
  }, [loadView, requestConfirmation, restoreHistory])

  useEffect(() => {
    const onPopState = () => {
      if (window.location.pathname !== '/') return
      const params = new URLSearchParams(window.location.search)
      const targetIndex = readHistoryIndex() ?? undefined
      const fromIndex = historyIndexRef.current
      void navigate(toConsoleView(params.get('frame'), params.get('panel')), 'pop', targetIndex, fromIndex)
    }
    // Plain links to console views (schedule rows, the frame directory) switch in
    // place too. Modified clicks keep the browser's open-in-new-tab behavior.
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null
      if (!(anchor instanceof HTMLAnchorElement) || anchor.target || anchor.hasAttribute('download')) return
      const url = new URL(anchor.href)
      if (url.origin !== window.location.origin || url.pathname !== '/' || url.hash) return
      event.preventDefault()
      void navigate(toConsoleView(url.searchParams.get('frame'), url.searchParams.get('panel')))
    }
    window.addEventListener('popstate', onPopState)
    document.addEventListener('click', onClick)
    return () => {
      window.removeEventListener('popstate', onPopState)
      document.removeEventListener('click', onClick)
    }
  }, [navigate])

  const { view, store } = screen
  return (
    <>
      {confirmationDialog}
      {loading && (
        <div role="status" aria-label="Opening" className="fixed inset-x-0 top-0 z-[100] h-0.5 animate-pulse bg-primary" />
      )}
      <Editor
        key={consoleViewHref(view)}
        initialStore={store}
        frameId={view.frameId}
        canManageFrames={canManageFrames}
        clerkEnabled={clerkEnabled}
        {...editorEntry(view, canManageFrames)}
        onNavigate={(next) => void navigate(next)}
        onDirtyChange={onDirtyChange}
      />
    </>
  )
}
