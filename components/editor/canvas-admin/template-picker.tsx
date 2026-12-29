'use client'

import { Plus } from 'lucide-react'
import type { CanvasTemplateId } from '@/lib/types'
import { CANVAS_TEMPLATES } from '@/lib/canvas/templates'
import { EditorButton } from '@/components/editor/controls'
import { ConsolePanel } from '../frame-admin/console-panel'

export function TemplatePicker({
  onPick,
  onClose,
  disabled = false,
}: {
  onPick: (id: CanvasTemplateId) => void
  onClose: () => void
  disabled?: boolean
}) {
  return (
    <ConsolePanel
      title="Starter shows"
      subtitle="Create a ready-made canvas album from a template"
      actions={
        <EditorButton
          type="button"
          variant="quiet"
          size="sm"
          className="h-7 px-2 text-xs text-muted-foreground"
          onClick={onClose}
        >
          Close
        </EditorButton>
      }
    >
      <div role="group" aria-label="Starter shows" className="p-3">
        <ul className="grid gap-2 sm:grid-cols-2">
          {CANVAS_TEMPLATES.map((template) => (
            <li key={template.id}>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onPick(template.id)}
                className="group flex h-full w-full items-start gap-2 rounded-md border border-border bg-card px-3 py-2.5 text-left transition-colors hover:border-primary/50 hover:bg-muted/30 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold leading-tight text-foreground">
                    {template.name}
                  </span>
                  <span className="mt-1 block text-[11px] leading-snug text-muted-foreground">
                    {template.description}
                  </span>
                </span>
                <Plus className="mt-0.5 size-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-primary" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </ConsolePanel>
  )
}
