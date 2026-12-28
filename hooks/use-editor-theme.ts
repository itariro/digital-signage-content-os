'use client'

import { useEffect, useState } from 'react'
import { resolveEditorTheme, type EditorTheme } from '@/lib/editor-theme'

function themeFromDocument(root: HTMLElement, systemPrefersDark: boolean): EditorTheme {
  const explicit = root.classList.contains('dark') ? 'dark' : root.classList.contains('light') ? 'light' : null
  return resolveEditorTheme(explicit, systemPrefersDark)
}

export function useEditorTheme(): EditorTheme {
  const [theme, setTheme] = useState<EditorTheme>('light')

  useEffect(() => {
    const root = document.documentElement
    const systemPreference = window.matchMedia('(prefers-color-scheme: dark)')
    const sync = () => setTheme(themeFromDocument(root, systemPreference.matches))

    sync()
    const observer = new MutationObserver(sync)
    observer.observe(root, { attributes: true, attributeFilter: ['class'] })
    systemPreference.addEventListener('change', sync)
    return () => {
      observer.disconnect()
      systemPreference.removeEventListener('change', sync)
    }
  }, [])

  return theme
}
