export type ConsoleSection = 'layouts' | 'albums' | 'schedule' | 'experiences' | 'canvas'

export type ConsoleView = { frameId?: string; panel?: ConsoleSection | 'frames' }

const PANELS: readonly string[] = ['frames', 'layouts', 'albums', 'schedule', 'experiences', 'canvas']

export function toConsoleView(frame?: string | null, panel?: string | null): ConsoleView {
  return {
    frameId: frame || undefined,
    panel: panel && PANELS.includes(panel) ? (panel as ConsoleView['panel']) : undefined,
  }
}

export function consoleViewHref({ frameId, panel }: ConsoleView): string {
  const params = new URLSearchParams()
  if (frameId) params.set('frame', frameId)
  if (panel) params.set('panel', panel)
  const query = params.toString()
  return query ? `/?${query}` : '/'
}

/** What the editor should open for a view, given what this user may manage. */
export function editorEntry({ panel }: ConsoleView, canManageFrames: boolean) {
  return {
    initialPanel: panel === 'frames' && canManageFrames ? ('frames' as const) : null,
    initialSection: canManageFrames && panel && panel !== 'frames' ? panel : null,
  }
}
