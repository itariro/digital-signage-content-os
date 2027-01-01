'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { mutate } from 'swr'
import { toast } from 'sonner'
import type { FrameStore } from '@/lib/types'
import { consoleViewHref, editorEntry, toConsoleView, type ConsoleView } from '@/lib/console/view'
import { Editor } from './editor'
import { useAlertConfirmation } from '@/components/ui/use-alert-confirmation'

type ConsoleAppProps = {
  initialStore: FrameStore
  initialView: ConsoleView
  canManageFrames: boolean
  clerkEnabled: boolean
}

function storeUrl(frameId?: string) {
  return frameId ? `/api/store?frame=${encodeURIComponent(frameId)}` : '/api/store'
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
  const requestRef = useRef(0)
  const hrefRef = useRef(consoleViewHref(initialView))
  const { requestConfirmation, confirmationDialog } = useAlertConfirmation()

  const onDirtyChange = useCallback((dirty: boolean) => {
    dirtyRef.current = dirty
  }, [])

  const loadView = useCallback(async (view: ConsoleView, history: 'push' | 'pop') => {
    const href = consoleViewHref(view)
    if (href === hrefRef.current) {
      requestRef.current += 1
      setLoading(false)
      return
    }
    const request = ++requestRef.current
    setLoading(true)
    try {
      const url = storeUrl(view.frameId)
      const response = await fetch(url, { credentials: 'include', cache: 'no-store' })
      if (!response.ok) throw new Error(`Could not open that frame (HTTP ${response.status})`)
      const store = (await response.json()) as FrameStore
      if (request !== requestRef.current) return
      await mutate(url, store, { revalidate: false })
      if (history === 'push') window.history.pushState(null, '', href)
      hrefRef.current = href
      dirtyRef.current = false
      setScreen({ view, store })
    } catch (error) {
      if (request !== requestRef.current) return
      if (history === 'pop') window.history.pushState(null, '', hrefRef.current)
      toast.error(error instanceof Error ? error.message : 'Could not open that frame')
    } finally {
      if (request === requestRef.current) setLoading(false)
    }
  }, [])

  const navigate = useCallback((view: ConsoleView, history: 'push' | 'pop' = 'push') => {
    const href = consoleViewHref(view)
    if (href === hrefRef.current) {
      requestRef.current += 1
      setLoading(false)
      return
    }
    if (dirtyRef.current) {
      requestConfirmation({
        title: 'Discard unsaved changes?',
        description: 'Your current layout has unsaved changes. Discard them to continue.',
        confirmLabel: 'Discard changes',
        onConfirm: () => loadView(view, history),
        onCancel: () => {
          if (history === 'pop') window.history.pushState(null, '', hrefRef.current)
        },
      })
      return
    }
    void loadView(view, history)
  }, [loadView, requestConfirmation])

  useEffect(() => {
    const onPopState = () => {
      if (window.location.pathname !== '/') return
      const params = new URLSearchParams(window.location.search)
      void navigate(toConsoleView(params.get('frame'), params.get('panel')), 'pop')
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
