'use client'

import { ArrowLeft, Frame, Loader2, Moon, Play, Sun, UserRound } from 'lucide-react'
import { useEditorTheme } from '@/hooks/use-editor-theme'
import { EditorButton, IconButton } from './controls'
import { APP_VERSION } from '@/lib/version'
import { saveEditorThemePreference } from '@/lib/editor-theme'
import { FrameSwitcher } from './frame-switcher'
import { Show, UserButton } from '@clerk/nextjs'
import { toast } from 'sonner'

type TopBarProps = {
  singleFrame?: boolean
  clerkEnabled?: boolean
  localNowMs?: number
  canvasNowMs?: number
  dirty: boolean
  saving: boolean
  onSave: () => void
  onPreview: () => void
  currentFrameId: string
  onSelectFrame: (id: string) => boolean
  onBackToWorkspace?: () => void
  workspaceMode?: boolean
}

export function ThemeToggle() {
  const isDark = useEditorTheme() === 'dark'

  function toggleTheme() {
    const nextIsDark = !isDark
    document.documentElement.classList.toggle('dark', nextIsDark)
    document.documentElement.classList.toggle('light', !nextIsDark)

    const result = saveEditorThemePreference(() => window.localStorage, nextIsDark ? 'dark' : 'light')
    if (!result.ok) toast.error('Could not save theme preference')
  }

  const label = isDark ? 'Switch to light mode' : 'Switch to dark mode'
  return (
    <IconButton label={label} onClick={toggleTheme}>
      {isDark ? <Sun className="size-4" aria-hidden /> : <Moon className="size-4" aria-hidden />}
    </IconButton>
  )
}

export function TopBar({
  dirty,
  saving,
  onSave,
  onPreview,
  currentFrameId,
  onSelectFrame,
  onBackToWorkspace,
  workspaceMode = false,
  singleFrame = false,
  clerkEnabled = false,
  localNowMs,
  canvasNowMs,
}: TopBarProps) {
  return (
    <header className="editor-panel sticky top-0 z-20 flex h-12 shrink-0 items-center gap-2 border-b border-border px-3 lg:px-4">
      <div className="flex min-w-0 flex-1 items-center gap-2 pr-2">
        {onBackToWorkspace && (
          <IconButton label="All frames" onClick={onBackToWorkspace}>
            <ArrowLeft className="size-4" aria-hidden />
          </IconButton>
        )}
        <span className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
          <Frame className="size-4" aria-hidden />
        </span>
        <div className="hidden items-baseline gap-1.5 sm:flex">
          <span className="text-sm font-semibold text-foreground">mural</span>
          <span className="text-[10px] font-medium text-muted-foreground" aria-label={`Version ${APP_VERSION}`}>
            v{APP_VERSION}
          </span>
        </div>
      </div>

      {!workspaceMode && (
        <FrameSwitcher
          singleFrame={singleFrame}
          localNowMs={localNowMs}
          canvasNowMs={canvasNowMs}
          currentFrameId={currentFrameId}
          onSelectFrame={onSelectFrame}
        />
      )}

      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        {!workspaceMode && (
          <>
            <EditorButton
              type="button"
              variant="secondary"
              aria-label="Preview layout"
              onClick={onPreview}
              className="h-8 gap-1.5 px-2.5 text-xs font-medium lg:hidden"
            >
              <Play className="size-3.5" aria-hidden />
              <span className="hidden sm:inline">Preview</span>
            </EditorButton>
            <EditorButton
              type="button"
              variant="primary"
              onClick={onSave}
              disabled={saving || !dirty}
              className="relative h-8 px-3 text-xs font-semibold lg:hidden"
            >
              {saving && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
              {dirty ? 'Save' : 'Saved'}
              {dirty && !saving && (
                <span className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full bg-accent ring-2 ring-card" aria-label="Unsaved changes" />
              )}
            </EditorButton>
          </>
        )}
        {clerkEnabled ? (
          <div className="ml-1 flex items-center gap-2">
            <Show when="signed-in">
              <UserButton />
            </Show>
          </div>
        ) : (
          <IconButton label="Account (sign-in unavailable)" disabled className="ml-1 text-foreground/70 disabled:opacity-100">
            <UserRound className="size-4" aria-hidden />
          </IconButton>
        )}
      </div>
    </header>
  )
}
