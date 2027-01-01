# Compact Frame Directory Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the frame picker about half as wide, remove layout assignment from it, put frame telemetry and actions inside each card, and make its cards and footer more compact.

**Architecture:** Keep `FrameSwitcher` responsible for picker behavior and use the existing shared `FrameCard` for its visual entries. Add optional telemetry, actions, and compact sizing to `FrameCard`; use the directory's existing output and enrollment summaries without changing APIs.

**Tech Stack:** React, TypeScript, Tailwind CSS, Base UI Popover, Vitest, Testing Library.

---

## File map

- Modify `components/editor/frame-card.tsx` to render optional telemetry/actions and compact sizing inside medium/large cards.
- Modify `components/editor/frame-switcher.tsx` to narrow the popover, use one column, remove layout assignment, and supply card telemetry/actions.
- Create `tests/frame-switcher-directory.test.tsx` for picker layout, telemetry, actions, and selection behavior.

### Task 1: Add Frame Directory behavior tests

**Files:**
- Create: `tests/frame-switcher-directory.test.tsx`

- [x] **Step 1: Add the picker regression test**

Create the test file with this fixture and test. It uses the same SWR provider and fetch stubbing patterns as the existing editor tests.

```tsx
// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { FrameSwitcher } from '@/components/editor/frame-switcher'
import type { Frame } from '@/lib/frame-directory'

const frame: Frame = {
  id: 'physical-1',
  name: 'Lobby display',
  type: 'physical',
  layoutId: 'layout-1',
  layoutName: 'Morning',
  layouts: [{ id: 'layout-1', name: 'Morning' }],
  resolutionWidth: 1920,
  resolutionHeight: 1080,
  screenWidthMm: null,
  screenHeightMm: null,
  output: {
    mode: 'local',
    layoutId: 'layout-1',
    layoutName: 'Morning',
    albumName: null,
    canvasId: null,
    canvasName: null,
    canvasRevision: null,
    slotId: null,
    marker: null,
    count: null,
    effectiveAt: null,
    releaseAt: null,
    identifyUntil: null,
    preRoll: false,
  },
  enrollment: {
    instanceId: 'device-1',
    endpointOrigin: null,
    paired: true,
    syncEnabled: true,
    lastSyncAt: new Date().toISOString(),
    lastError: null,
    running: false,
  },
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async () =>
    new Response(JSON.stringify([frame]), { status: 200 }),
  ))
})

function renderPicker(onSelectFrame = vi.fn(() => true)) {
  return render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <FrameSwitcher currentFrameId={frame.id} onSelectFrame={onSelectFrame} />
    </SWRConfig>,
  )
}

describe('FrameSwitcher directory', () => {
  it('keeps the picker compact and puts selected-frame telemetry and actions inside its card', async () => {
    const onSelectFrame = vi.fn(() => true)
    renderPicker(onSelectFrame)

    fireEvent.click(await screen.findByRole('button', { name: 'Frames 1' }))
    const card = await screen.findByRole('article')

    expect(within(card).getByText('Screen: local layout Morning')).toBeTruthy()
    expect(within(card).getByText(/Enrolled as device-1.*Synced/)).toBeTruthy()
    expect(within(card).getByRole('button', { name: 'Copy Lobby display URL' })).toBeTruthy()
    expect(within(card).getByRole('button', { name: 'Edit Lobby display' })).toBeTruthy()
    expect(within(card).getByRole('link', { name: 'Open Lobby display' })).toBeTruthy()
    expect(card.className).toContain('p-2')
    expect(card.querySelector('.max-w-20')).toBeTruthy()
    const actions = within(card).getByRole('group', { name: 'Lobby display actions' })
    expect(actions.className).toContain('mt-1')
    expect(actions.className).toContain('pt-0.5')
    const copyButton = within(actions).getByRole('button', { name: 'Copy Lobby display URL' })
    expect(copyButton.className).toContain('size-6')
    expect(copyButton.className).toContain('[@media(pointer:coarse)]:min-h-11')
    expect(screen.queryByRole('combobox', { name: 'Local layout for Lobby display' })).toBeNull()

    const popover = document.querySelector('[data-slot="popover-content"]')
    expect(popover?.className).toContain('w-[min(94dvw,28rem)]')

    const frameSection = screen.getByRole('region', { name: 'Frames' })
    expect(frameSection.querySelector('.flex.flex-col.gap-3')).toBeTruthy()
    expect(frameSection.querySelector('.grid-cols-2')).toBeNull()

    fireEvent.click(within(card).getByRole('button', { name: 'Select Lobby display' }))
    expect(onSelectFrame).toHaveBeenCalledWith(frame.id)
  })
})
```

- [x] **Step 2: Run the test and confirm it fails against the current picker**

Run: `pnpm exec vitest run tests/frame-switcher-directory.test.tsx`

Expected: FAIL because output and actions are outside the card, layout assignment is present, and the picker is still 54rem wide.

### Task 2: Embed directory details and actions in compact cards

**Files:**
- Modify: `components/editor/frame-card.tsx`
- Modify: `components/editor/frame-switcher.tsx`
- Test: `tests/frame-switcher-directory.test.tsx`

- [x] **Step 1: Add optional card content**

In `components/editor/frame-card.tsx`, import `ReactNode` as a type and add these optional fields to `FrameCardProps`:

```tsx
compact?: boolean
telemetry?: ReactNode
actions?: ReactNode
```

For medium and large cards, render telemetry and actions after the selectable card content and before `</article>`. When `compact` is true, use `p-2`, an 80px maximum preview, and tighter internal spacing. Keep the action group outside the frame-selection button. The compact footer uses `mt-1 gap-1 pt-0.5`; icon controls use `size="icon-xs"` and 44px minimum dimensions on coarse pointers:

```tsx
{telemetry ? (
  <div className="mt-2 space-y-1 text-[10px] text-muted-foreground">
    {telemetry}
  </div>
) : null}
{actions ? (
  <div
    role="group"
    aria-label={`${frame.name} actions`}
    className={cn(
      "mt-3 flex flex-wrap items-center justify-end gap-1.5 border-t border-border pt-2",
      compact && "mt-1 gap-1 pt-0.5",
    )}
  >
    {actions}
  </div>
) : null}
```

- [x] **Step 2: Refactor the FrameSwitcher entries**

In `components/editor/frame-switcher.tsx`:

1. Change the popover width to `w-[min(94dvw,28rem)]` and use a flex column for both attention and regular frame entries.
2. Remove the local-layout `Select`, checkmark, `assignLayout`, and their imports. Keep the card's existing layout name as identifying information.
3. Remove the first-enrollment summary from the popover header. Put output text inside each card and show the selected frame's enrollment summary in that card:

```tsx
compact
telemetry={frame.output || (frame.id === currentFrameId && frame.enrollment) ? (
  <>
    {frame.output ? (
      <p>{directoryOutputLine(frame.output, canvasNowMs)}</p>
    ) : null}
    {frame.id === currentFrameId && frame.enrollment ? (
      <p>{enrollmentSummaryLine(frame.enrollment, localNowMs)}</p>
    ) : null}
  </>
) : undefined}
```

Pass copy, edit, and open-display controls through `actions`. Keep their accessible labels and existing handlers. Move the attention-state restore/remove controls into the same card action slot. Remove the separate output paragraph and detached action rows.

Set `showOutputLine={false}` for picker cards so the directory's richer output line is shown only once through `telemetry`.
Enable `compact` only for picker cards. Pass `undefined` instead of an empty telemetry fragment when no output or selected-frame enrollment data exists.

- [x] **Step 3: Run the focused tests**

Run: `pnpm exec vitest run tests/frame-switcher-directory.test.tsx tests/frame-workspace-directory.test.tsx tests/alert-confirmation.test.tsx tests/frame-admin-dashboard-ui.test.tsx`

Expected: All four files pass. Tests confirm the width, single-column list, compact card/footer sizing, responsive hit-area classes, telemetry placement, in-card controls, removed layout selector, and unchanged selection callback.

- [x] **Step 4: Check types and whitespace**

Run:

```bash
pnpm exec tsc --noEmit
git diff --check
```

Expected: TypeScript exits 0 and `git diff --check` reports no errors.

- [x] **Step 5: Verify the live picker at desktop and mobile widths**

Open the Frame Directory in the local app. Confirm it is about 28rem wide on desktop and fits within a 390px viewport without horizontal overflow. At desktop, confirm the card drops from about 193px to 145px and the footer from about 49px to 27px; verify output and sync details appear inside the selected card, all card actions stay visually attached, and no layout selector remains.

- [x] **Step 6: Run the production build**

Run: `pnpm build`

Expected: Next.js completes compilation, TypeScript validation, and page generation successfully.
