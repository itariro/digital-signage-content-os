# Frame workspace shell and views implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put the console workspace inside the app shell, improve frame-directory actions, and provide useful selected-frame Preview, Schedule, and Performance views.

**Architecture:** Keep `Editor` as the console shell owner and render `ConsoleFrameWorkspace` inside its content area. Use a small view-aware sidebar and reusable frame form/actions, while the workspace owns selected-frame data. Preview refreshes the directory once and the selected store, rather than starting requests for every frame.

**Tech Stack:** Next.js 16 App Router, React, TypeScript, SWR, existing shadcn/Base UI components, Vitest, Testing Library.

---

## File structure

- Modify `components/editor/editor.tsx` to render the workspace inside the shared top bar, app sidebar, and content shell.
- Create `components/editor/console-sidebar.tsx` for the workspace/editor sidebar item sets; keep selection and route decisions in `Editor`.
- Modify `components/editor/top-bar.tsx` to omit editor-only controls while the workspace is active.
- Modify `components/editor/console-frame-workspace.tsx` for workspace actions, selected tabs, and selected-frame refresh policy.
- Modify `components/editor/workspace/frame-directory-pane.tsx` and create `components/editor/workspace/frame-add-menu.tsx` for the asset search/add controls and type labels.
- Extract `components/editor/frame-form-dialog.tsx` from the existing `FrameSwitcher` form so the editor picker and workspace use one create/edit implementation.
- Modify `components/editor/frame-admin-panel.tsx` to open enrollment directly from the Add menu.
- Create `components/editor/workspace/frame-performance.tsx` to route physical/local frames to the existing `DashboardTab` and show explicit telemetry states for virtual/pending frames.
- Modify `components/editor/workspace/frame-preview.tsx` to choose the current output and fit the frame orientation and resolution.
- Add focused tests under `tests/`; preserve existing editor, frame-admin, and frame-switcher tests.

## Task 1: Render workspace inside the shared console shell

**Files:**
- Create: `components/editor/console-sidebar.tsx`
- Modify: `components/editor/editor.tsx`
- Modify: `components/editor/top-bar.tsx`
- Test: `tests/editor-shell.test.ts`

- [ ] **Step 1: Add a failing shell regression test**

Append this test to the existing `describe('editor navigation shell', ...)` block in `tests/editor-shell.test.ts`:

```ts
it('renders the workspace under the shared top bar and view-aware sidebar', () => {
  expect(editorSource).toContain('<TopBar')
  expect(editorSource).toContain('<ConsoleSidebar')
  expect(editorSource).toContain("view={showWorkspace ? 'workspace' : 'editor'}")
  expect(editorSource).toContain('<ConsoleFrameWorkspace')
  expect(editorSource).not.toContain('if (showWorkspace) {\n    return')
})
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `pnpm exec vitest run tests/editor-shell.test.ts`

Expected: the new shell test fails because the workspace currently returns before the shared top bar and sidebar render.

- [ ] **Step 3: Add the view-aware sidebar interface**

Create `components/editor/console-sidebar.tsx` with the shared view contract:

```tsx
export type ConsoleSidebarView = 'workspace' | 'editor'
export type ConsoleSidebarPanelId =
  | 'widgets' | 'frames' | 'canvas' | 'properties' | 'layers'
  | 'layouts' | 'albums' | 'fonts' | 'schedule' | 'notifications' | 'experiences'

export type ConsoleSidebarProps = {
  view: ConsoleSidebarView
  activeItem: ConsoleSidebarPanelId | 'workspace' | null
  canManageFrames: boolean
  onSelect: (id: ConsoleSidebarPanelId, trigger: HTMLButtonElement) => void
  onWorkspace: () => void
}
```

Render Workspace, Canvas, frame administration, and the existing `ThemeToggle` for the workspace view. Render the current editor sections for the editor view. Keep the existing `IconButton` component, `aria-label`, `aria-expanded`, and active-state patterns. The Workspace item calls `onWorkspace`; panel items call `onSelect(id, event.currentTarget)` so the existing drawer trigger/focus behavior is preserved.

- [ ] **Step 4: Move the workspace branch into the shared shell**

In `Editor`, keep the shared `TopBar` and shell outside the `showWorkspace` condition. Render `ConsoleFrameWorkspace` as the workspace branch of the shell's main content and render the existing canvas/editor content as the editor branch:

```tsx
<div className="relative flex min-h-0 flex-1 overflow-hidden">
  <ConsoleSidebar
    view={showWorkspace ? 'workspace' : 'editor'}
    activeItem={showWorkspace ? activeDrawer ?? 'workspace' : activeDrawer}
    canManageFrames={canManageFrames}
    onSelect={(id, trigger) => toggleDrawer(id, trigger)}
    onWorkspace={() => (showWorkspace ? closeDrawer() : onNavigate?.({}))}
  />
  {showWorkspace && (
    <main className="min-h-0 min-w-0 flex-1">
      <ConsoleFrameWorkspace
        initialPanel={initialPanel}
        onEditFrame={(id, panel) => openConsoleFrame(id, panel)}
        onOpenArranger={(id) => id && openConsoleFrame(id, 'canvas')}
      />
    </main>
  )}
</div>
```

Keep the existing `TopBar` before this shell and pass `workspaceMode={showWorkspace}`. Use the existing `activeDrawer` and `toggleDrawer` state rather than introducing a second copy. Keep the existing editor main markup in the editor branch rather than extracting a speculative component. Keep `EditorDrawer` available in workspace mode for Canvas management and frame administration; omit editor-only drawers there. Add a `workspaceMode?: boolean` prop to `TopBar`; hide the frame picker, Save, and Preview controls in workspace mode while retaining the app identity and account controls. Keep `singleFrame` behavior unchanged.

- [ ] **Step 5: Run the shell regression tests**

Run: `pnpm exec vitest run tests/editor-shell.test.ts tests/console-view.test.ts`

Expected: both test files pass, including the existing editor drawer and navigation checks.

- [ ] **Step 6: Commit the shell change**

```bash
git add components/editor/console-sidebar.tsx components/editor/editor.tsx components/editor/top-bar.tsx tests/editor-shell.test.ts
git commit -m "Use the shared shell for the frame workspace" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 2: Add workspace creation and management actions

**Files:**
- Create: `components/editor/workspace/frame-add-menu.tsx`
- Create: `components/editor/frame-form-dialog.tsx`
- Modify: `components/editor/frame-switcher.tsx`
- Modify: `components/editor/workspace/frame-directory-pane.tsx`
- Modify: `components/editor/console-frame-workspace.tsx`
- Modify: `components/editor/frame-admin-panel.tsx`
- Test: `tests/frame-workspace-add.test.tsx`

- [ ] **Step 1: Write the menu callback test**

Create `tests/frame-workspace-add.test.tsx` and assert the menu exposes the three existing workflows:

```tsx
it('routes each add choice to its matching workflow', () => {
  const onAddVirtual = vi.fn()
  const onEnrollPhysical = vi.fn()
  const onManageCanvas = vi.fn()
  render(
    <FrameAddMenu
      query=""
      onQuery={vi.fn()}
      onAddVirtual={onAddVirtual}
      onEnrollPhysical={onEnrollPhysical}
      onManageCanvas={onManageCanvas}
    />,
  )

  fireEvent.click(screen.getByRole('button', { name: 'Add virtual frame' }))
  expect(onAddVirtual).toHaveBeenCalledOnce()

  fireEvent.click(screen.getByRole('button', { name: 'More add options' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Enroll physical frame' }))
  expect(onEnrollPhysical).toHaveBeenCalledOnce()

  fireEvent.click(screen.getByRole('button', { name: 'More add options' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Create video wall' }))
  expect(onManageCanvas).toHaveBeenCalledOnce()
})
```

Import `fireEvent`, `render`, and `screen` from `@testing-library/react`, and `vi` from Vitest.

- [ ] **Step 2: Run the test and verify it fails**

Run: `pnpm exec vitest run tests/frame-workspace-add.test.tsx`

Expected: FAIL because `FrameAddMenu` does not exist.

- [ ] **Step 3: Extract the existing frame form**

Move the name, ID, resolution, and physical-size fields plus POST/PATCH save behavior from `FrameSwitcher` into `FrameFormDialog`. Give it `open`, `frame`, `onOpenChange`, and `onSaved` props. Preserve the existing response-error parsing, validation messages, and SWR refresh after success. Use the same component from the picker and the workspace; do not add a second frame form.

- [ ] **Step 4: Add the InputGroup split menu**

Implement `FrameAddMenu` using the existing `InputGroup`, `InputGroupInput`, `InputGroupAddon`, `InputGroupButton`, and `DropdownMenu` exports. Its controlled props are:

```tsx
type FrameAddMenuProps = {
  query: string
  onQuery: (value: string) => void
  onAddVirtual: () => void
  onEnrollPhysical: () => void
  onManageCanvas: () => void
}
```

Use the Add button for virtual-frame creation; use the dropdown for physical enrollment and Canvas management. In `FrameDirectoryPane`, replace the standalone search control with this component. In `ConsoleFrameWorkspace`, open the extracted form, open `FrameAdminPanel` at its enrollment/codes view, or set the shared Canvas drawer active. Add an optional `initialView="frames"` prop to `FrameAdminPanel`; its default remains `dashboard`. Key the panel by `initialView` so opening the enrollment menu while the administration drawer is already mounted switches to the codes view.

- [ ] **Step 5: Run focused tests**

Run: `pnpm exec vitest run tests/frame-workspace-add.test.tsx tests/frame-switcher.test.ts tests/frame-admin-console.test.tsx`

Expected: all tests pass; creation and editing still use the same `/api/frames` POST/PATCH behavior.

- [ ] **Step 6: Commit the add workflows**

```bash
git add components/editor/frame-form-dialog.tsx components/editor/frame-switcher.tsx components/editor/workspace/frame-add-menu.tsx components/editor/workspace/frame-directory-pane.tsx components/editor/console-frame-workspace.tsx components/editor/frame-admin-panel.tsx tests/frame-workspace-add.test.tsx
git commit -m "Add frame actions to the workspace directory" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 3: Show frame type and canvas management in the workspace sidebar

**Files:**
- Modify: `components/editor/console-sidebar.tsx`
- Modify: `components/editor/workspace/frame-directory-pane.tsx`
- Modify: `components/editor/console-frame-workspace.tsx`
- Test: `tests/frame-workspace-directory.test.tsx`

- [ ] **Step 1: Add a failing frame-type accessibility test**

Create a test that renders one physical and one virtual frame and asserts both a visible type label and a status label are present:

```tsx
expect(screen.getByText('Physical')).toBeTruthy()
expect(screen.getByText('Virtual')).toBeTruthy()
expect(screen.getByText('Online')).toBeTruthy()
```

- [ ] **Step 2: Run the directory test**

Run: `pnpm exec vitest run tests/frame-workspace-directory.test.tsx`

Expected: FAIL because directory items currently show status but not frame type.

- [ ] **Step 3: Render type and status labels**

Add a `FRAME_TYPE_TONE` mapping for `physical`, `virtual`, `pending`, and `local`, using existing semantic theme tokens. Render a type badge beside the existing `frameStatus` label. Keep the `All`, `Physical`, `Virtual`, and `Walls` filters. Add Canvas management as an app-sidebar action, not a fifth frame filter.

Use a physical test fixture with `enrollment.paired: true` and a virtual fixture with no enrollment; the expected status labels are `Online` and `Available`.

- [ ] **Step 4: Verify directory behavior**

Run: `pnpm exec vitest run tests/frame-workspace-directory.test.tsx tests/frame-directory.test.ts tests/frame-directory-api.test.ts`

Expected: all filters, status handling, and reconciliation tests pass.

- [ ] **Step 5: Commit directory semantics**

```bash
git add components/editor/console-sidebar.tsx components/editor/workspace/frame-directory-pane.tsx components/editor/console-frame-workspace.tsx tests/frame-workspace-directory.test.tsx
git commit -m "Identify frame types in the workspace directory" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 4: Replace albums with a frame-specific performance view

**Files:**
- Create: `components/editor/workspace/frame-performance.tsx`
- Modify: `components/editor/console-frame-workspace.tsx`
- Test: `tests/frame-workspace-performance.test.tsx`
- Reuse: `components/editor/frame-admin/dashboard-tab.tsx`

- [ ] **Step 1: Test frame-type routing**

Mock `DashboardTab` and test that a physical frame renders it with `mode="console"` and its own `instanceId`; local, virtual, and pending frames render explicit no-telemetry/awaiting-device messages and never mount `DashboardTab`.

- [ ] **Step 2: Run the test and verify it fails**

Run: `pnpm exec vitest run tests/frame-workspace-performance.test.tsx`

Expected: FAIL because the Performance tab does not exist.

- [ ] **Step 3: Add the Performance panel**

Create `FramePerformance` with a `frame: Frame` prop. Route only physical frames to `DashboardTab` using `<DashboardTab instanceId={frame.id} mode="console" />`. Local browser displays, virtual frames, and pending frames should render stable explanations for why console telemetry is unavailable.

- [ ] **Step 4: Replace the tab set**

Change the tab IDs and labels in `ConsoleFrameWorkspace` to `preview`, `schedule`, and `performance`. Remove the workspace Albums content; leave album editing in the editor sidebar. Preserve the current SchedulePanel props and save path.

- [ ] **Step 5: Verify selected-frame views**

Run: `pnpm exec vitest run tests/frame-workspace-performance.test.tsx tests/frame-admin-dashboard-ui.test.tsx tests/frame-admin-dashboard.test.ts tests/frame-admin-console.test.tsx`

Expected: dashboard behavior, actions, and polling tests pass for physical frames; local, virtual, and pending states contain no telemetry values.

- [ ] **Step 6: Commit the selected-frame tabs**

```bash
git add components/editor/workspace/frame-performance.tsx components/editor/console-frame-workspace.tsx tests/frame-workspace-performance.test.tsx
git commit -m "Add selected-frame performance view" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 5: Make preview reflect the selected frame output

**Files:**
- Modify: `components/editor/console-frame-workspace.tsx`
- Modify: `components/editor/workspace/frame-preview.tsx`
- Modify: `components/frame/frame-display.tsx`
- Create: `lib/frame-viewport.ts`
- Test: `tests/frame-workspace-preview.test.tsx`
- Test: `tests/frame-viewport.test.ts`

- [ ] **Step 1: Add failing output-selection tests**

Test that `FramePreview` receives the server-reported `output.layoutId`, frame width/height, and timezone; it renders the resolution label and has no layout-selection or edit controls.

- [ ] **Step 2: Run the preview test**

Run: `pnpm exec vitest run tests/frame-workspace-preview.test.tsx`

Expected: FAIL because the preview currently chooses from the local schedule and fixed `FRAME_WIDTH`/`FRAME_HEIGHT`, and does not display the selected frame's resolution.

- [ ] **Step 3: Use current output and frame aspect**

Pass `selected.output?.layoutId`, `selected.resolutionWidth`, and `selected.resolutionHeight` into `FramePreview`. Select the server-reported layout before the client-side schedule fallback. Fit the rendered scene to the selected frame aspect while keeping the frame's content coordinate system intact. Add a visible resolution and orientation label. Keep the preview explicitly labeled as a rendered preview, not a screenshot. Make the local display rotate portrait-authored layouts to the current viewport orientation using the same 1080×1920 content coordinate system, and test the viewport fit for portrait and landscape.

- [ ] **Step 4: Refresh only the current preview**

Set the existing directory SWR refresh to 15 seconds while Preview is selected and 30 seconds otherwise. Set the selected `/api/store?frame=<id>` SWR refresh to 15 seconds only while Preview is selected. Do not create per-frame polling. Show an error or stale/offline message when the latest selected data cannot be loaded.

- [ ] **Step 5: Verify preview and tab behavior**

Run: `pnpm exec vitest run tests/frame-workspace-preview.test.tsx tests/frame-directory-api.test.ts tests/frame-switcher.test.ts`

Expected: the active layout, aspect label, selected-frame refresh, and existing directory behavior pass.

- [ ] **Step 6: Commit Preview**

```bash
git add components/editor/console-frame-workspace.tsx components/editor/workspace/frame-preview.tsx tests/frame-workspace-preview.test.tsx
git commit -m "Preview the selected frame output" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```

## Task 6: Verify the complete workspace in the browser

**Files:**
- Verify: `components/editor/editor.tsx`, `components/editor/console-frame-workspace.tsx`, `components/editor/workspace/frame-directory-pane.tsx`

- [ ] **Step 1: Run type-check and focused tests**

Run: `pnpm exec tsc --noEmit && pnpm exec vitest run tests/editor-shell.test.ts tests/console-view.test.ts tests/frame-workspace-add.test.tsx tests/frame-workspace-directory.test.tsx tests/frame-workspace-performance.test.tsx tests/frame-workspace-preview.test.tsx tests/frame-switcher.test.ts tests/frame-admin-console.test.tsx`

Expected: TypeScript exits 0 and all selected tests pass.

- [ ] **Step 2: Run the production build**

Run: `pnpm build`

Expected: Next.js reports a successful production build and TypeScript phase.

- [ ] **Step 3: Capture runtime evidence**

Run the app on the assigned local port. Verify the workspace and editor share the top bar, their sidebars change by view, the Add menu routes each action, and the selected frame exposes Preview, Schedule, and Performance. Repeat at a narrow viewport and keyboard-navigate the Add menu and tabs.

Expected: no content renders behind the app shell, no horizontal overflow hides actions, and frame-type/status labels remain readable in light and dark themes.

## Execution notes

Before changing app routing or client boundaries, read the relevant installed Next.js 16 guide under `node_modules/next/dist/docs/`. Keep the local development server and generated `next-env.d.ts` changes out of commits. The separate video-wall plan completes live Canvas-slot rendering for Preview.
