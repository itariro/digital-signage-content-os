# Canvas Night toggle placement Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the Night preview button from the editor top bar into the canvas control strip beside Safe area without changing preview behavior.

**Architecture:** `Editor` keeps the only `nightPreview` state and passes it to both `Canvas` and `PreviewOverlay`. `Canvas` renders the toggled button next to the existing composition-guide `Segmented`; `TopBar` loses the button and its two props. Source-shape tests move with the control, and old docs get supersession notes.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript strict, Tailwind CSS 4, lucide-react, Vitest source-shape tests, `@vercel/before-and-after`.

**Commit policy:** This is the dedicated branch `agent/canvas-night-and-storage-1130a`, branched from `origin/main`. Commit after each code task. Re-read every listed file immediately before editing it. If its current contents differ from the excerpts in this plan, stop and ask instead of guessing.

---

### Task 1: Capture the before proof

**Files:**
- Create (untracked evidence): `.artifacts/night-toggle/night-before.png`

- [ ] **Step 1: Install or locate the capture tool**

Run:

```bash
which before-and-after || npm install -g @vercel/before-and-after
```

Expected: `before-and-after` resolves.

- [ ] **Step 2: Start an auth-free editor on port 3100**

The shared port 3000 is Clerk-gated and the capture browser has no signed-in session. Use this worktree's own dev server with Clerk keys unset so `app/page.tsx` renders `Editor` directly.

Run:

```bash
mkdir -p .artifacts/night-toggle
pnpm install --frozen-lockfile
CLERK_SECRET_KEY= NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY= pnpm dev -p 3100 > .artifacts/night-toggle/dev-3100.log 2>&1 &
echo $! > .artifacts/night-toggle/dev-3100.pid
for i in $(seq 1 90); do curl -fsS -o /dev/null http://localhost:3100/ && break; sleep 1; done
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3100/
lsof -nP -iTCP:3100 -sTCP:LISTEN
```

Expected: HTTP `200`, and `lsof` lists the process recorded in `.artifacts/night-toggle/dev-3100.pid`. If another process owns port 3100, stop and ask instead of capturing from it. Do not switch branches.

- [ ] **Step 3: Capture the viewport**

Run:

```bash
npx @vercel/before-and-after http://localhost:3100/ http://localhost:3100/ --size 1440x900 -o .artifacts/night-toggle/before
cp "$(ls -t .artifacts/night-toggle/before/localhost-before-*.png | head -n 1)" .artifacts/night-toggle/night-before.png
```

Expected: `.artifacts/night-toggle/night-before.png` shows the editor header with the Night button and the canvas guide strip below the frame. Verify the image content with OCR or direct inspection before reporting success.

### Task 2: Move the Night control with failing tests first

**Files:**
- Modify: `tests/widget-bar-state.test.ts:29-38`
- Modify: `tests/editor-visual-consistency.test.ts:86-115`
- Modify: `components/editor/top-bar.tsx:3`, `components/editor/top-bar.tsx:16-27`, `components/editor/top-bar.tsx:72`, `components/editor/top-bar.tsx:126-139`
- Modify: `components/editor/canvas.tsx:4`, `components/editor/canvas.tsx:12`, `components/editor/canvas.tsx:62-72`, `components/editor/canvas.tsx:77`, `components/editor/canvas.tsx:382-393`
- Modify: `components/editor/editor.tsx:468-479`, `components/editor/editor.tsx:544-554`

- [ ] **Step 1: Move the source-shape assertions**

In `tests/widget-bar-state.test.ts`, replace:

```ts
  it('Editor gives TopBar control of the existing Night preview state', () => {
    expect(editorSrc).toMatch(/const \[nightPreview,\s*setNightPreview\]\s*=\s*useState\(false\)/)
    expect(editorSrc).toMatch(/<TopBar[\s\S]*?nightPreview=\{nightPreview\}/)
    expect(editorSrc).toMatch(/<TopBar[\s\S]*?onToggleNight=/)
  })

  it('TopBar Night preview button reflects and toggles its controlled state', () => {
    expect(topBarSrc).toContain('aria-pressed={nightPreview}')
    expect(topBarSrc).toContain('onClick={onToggleNight}')
  })
```

with:

```ts
  it('Editor owns Night preview state and passes it to Canvas', () => {
    expect(editorSrc).toMatch(/const \[nightPreview,\s*setNightPreview\]\s*=\s*useState\(false\)/)
    expect(editorSrc).toMatch(/<Canvas[\s\S]*?nightPreview=\{nightPreview\}/)
    expect(editorSrc).toMatch(/<Canvas[\s\S]*?onToggleNight=/)
  })

  it('Canvas Night preview button reflects and toggles its controlled state', () => {
    expect(canvasSrc).toContain('aria-label="Night preview"')
    expect(canvasSrc).toContain('aria-pressed={nightPreview}')
    expect(canvasSrc).toContain('onClick={onToggleNight}')
    expect(topBarSrc).not.toContain('aria-label="Night preview"')
    expect(topBarSrc).not.toContain('onClick={onToggleNight}')
  })
```

In `tests/editor-visual-consistency.test.ts`, replace:

```ts
    const { editor, 'top-bar': topBar, 'frame-switcher': frameSwitcher, 'preview-overlay': preview } = shellSources
```

with:

```ts
    const { editor, 'top-bar': topBar, 'frame-switcher': frameSwitcher, 'preview-overlay': preview, canvas } = shellSources
```

Replace:

```ts
    expect(topBar).toMatch(/<EditorButton\s+type="button"\s+aria-label="Night preview"\s+aria-pressed=\{nightPreview\}\s+variant="quiet"\s+onClick=\{onToggleNight\}\s+className=/)
```

with:

```ts
    expect(canvas).toMatch(/<EditorButton\s+type="button"\s+aria-label="Night preview"\s+aria-pressed=\{nightPreview\}\s+variant="quiet"\s+onClick=\{onToggleNight\}\s+className=/)
```

In the same test file, replace:

```ts
    for (const handler of ['onPreview', 'onSave', 'onExport', 'onToggleNight']) {
      expect(topBar).toContain(`onClick={${handler}}`)
    }
```

with:

```ts
    for (const handler of ['onPreview', 'onSave', 'onExport']) {
      expect(topBar).toContain(`onClick={${handler}}`)
    }
    expect(canvas).toContain('onClick={onToggleNight}')
```

- [ ] **Step 2: Run the tests to verify they fail**

Run:

```bash
npx vitest run tests/widget-bar-state.test.ts tests/editor-visual-consistency.test.ts
```

Expected: FAIL because `Canvas` has no Night button and still lacks `onToggleNight`, while `TopBar` still owns both.

- [ ] **Step 3: Remove the Night control from TopBar**

In `components/editor/top-bar.tsx`, replace the lucide import:

```ts
import { Download, Frame, Loader2, Moon, MoonStar, Play, Redo2, Sun, Undo2 } from 'lucide-react'
```

with:

```ts
import { Download, Frame, Loader2, Moon, Play, Redo2, Sun, Undo2 } from 'lucide-react'
```

Replace `TopBarProps`:

```ts
type TopBarProps = {
  singleFrame?: boolean
  clerkEnabled?: boolean
  editor: EditorApi
  isActive: boolean
  saving: boolean
  nightPreview: boolean
  onSave: () => void
  onPreview: () => void
  onToggleNight: () => void
  onExport: () => void
}
```

with:

```ts
type TopBarProps = {
  singleFrame?: boolean
  clerkEnabled?: boolean
  editor: EditorApi
  isActive: boolean
  saving: boolean
  onSave: () => void
  onPreview: () => void
  onExport: () => void
}
```

Replace the component signature:

```tsx
export function TopBar({ editor, isActive, saving, nightPreview, onSave, onPreview, onToggleNight, onExport, singleFrame = false, clerkEnabled = false }: TopBarProps) {
```

with:

```tsx
export function TopBar({ editor, isActive, saving, onSave, onPreview, onExport, singleFrame = false, clerkEnabled = false }: TopBarProps) {
```

Delete this entire button block:

```tsx
      <EditorButton
        type="button"
        aria-label="Night preview"
        aria-pressed={nightPreview}
        variant="quiet"
        onClick={onToggleNight}
        className={cn(
          'h-9 rounded-lg px-2.5 text-sm transition-colors',
          nightPreview ? 'bg-primary/10 text-primary' : 'bg-secondary text-foreground hover:bg-secondary/70',
        )}
      >
        <MoonStar className="size-4" aria-hidden />
        <span className="hidden sm:inline">Night</span>
      </EditorButton>
```

Keep `cn`, `Moon`, `ThemeToggle`, and every other header control unchanged.

- [ ] **Step 4: Add the Night control to Canvas**

In `components/editor/canvas.tsx`, replace:

```ts
import { Grid3x3, Lock, Scan } from 'lucide-react'
```

with:

```ts
import { Grid3x3, Lock, MoonStar, Scan } from 'lucide-react'
```

Replace:

```ts
import { Segmented } from './controls'
```

with:

```ts
import { EditorButton, Segmented } from './controls'
```

`nightPreview: boolean` is already present in `CanvasProps`. Add the callback after `onOverlayChange`:

```ts
  nightPreview: boolean
  overlay: Overlay
  onOverlayChange: (value: Overlay) => void
  onToggleNight: () => void
  onDrop: (payload: DropPayload, point: { x: number; y: number }) => void
```

Replace the component signature:

```tsx
export function Canvas({ editor, weather, now, album, night, nightPreview, overlay, onOverlayChange, onDrop }: CanvasProps) {
```

with:

```tsx
export function Canvas({ editor, weather, now, album, night, nightPreview, overlay, onOverlayChange, onToggleNight, onDrop }: CanvasProps) {
```

Replace the guide control block:

```tsx
        <div className="mt-4 flex flex-col items-center gap-2" onPointerDown={(event) => event.stopPropagation()}>
          <Segmented
            label="Composition guides"
            value={overlay}
            onChange={onOverlayChange}
            className="w-full max-w-sm"
            options={[
              { value: 'none', label: 'No guides' },
              { value: 'thirds', label: <><Grid3x3 className="size-4" aria-hidden />Thirds</> },
              { value: 'safe', label: <><Scan className="size-4" aria-hidden />Safe area</> },
            ]}
          />
          <p className="text-center font-mono text-xs text-muted-foreground">
```

with:

```tsx
        <div className="mt-4 flex flex-col items-center gap-2" onPointerDown={(event) => event.stopPropagation()}>
          <div className="flex w-full max-w-sm items-center gap-2">
            <Segmented
              label="Composition guides"
              value={overlay}
              onChange={onOverlayChange}
              className="w-auto min-w-0 flex-1 basis-0"
              options={[
                { value: 'none', label: 'No guides' },
                { value: 'thirds', label: <><Grid3x3 className="size-4" aria-hidden />Thirds</> },
                { value: 'safe', label: <><Scan className="size-4" aria-hidden />Safe area</> },
              ]}
            />
            <EditorButton
              type="button"
              aria-label="Night preview"
              aria-pressed={nightPreview}
              variant="quiet"
              onClick={onToggleNight}
              className={cn(
                'h-8 shrink-0 rounded-lg px-2.5 text-xs transition-colors',
                nightPreview ? 'bg-primary/10 text-primary' : 'bg-secondary text-foreground hover:bg-secondary/70',
              )}
            >
              <MoonStar className="size-4" aria-hidden />
              <span className="hidden sm:inline">Night</span>
            </EditorButton>
          </div>
          <p className="text-center font-mono text-xs text-muted-foreground">
```

Keep `night={nightPreview ? night : null}` on `FrameScene` unchanged.

- [ ] **Step 5: Move the Editor wiring**

In `components/editor/editor.tsx`, replace the `TopBar` call:

```tsx
        <TopBar
          singleFrame={singleFrame}
          clerkEnabled={clerkEnabled}
          editor={editor}
          isActive={store.activeId === state.layoutId}
          saving={saving}
          nightPreview={nightPreview}
          onSave={save}
          onPreview={() => setPreviewOpen(true)}
          onToggleNight={() => setNightPreview((value) => !value)}
          onExport={exportLayout}
        />
```

with:

```tsx
        <TopBar
          singleFrame={singleFrame}
          clerkEnabled={clerkEnabled}
          editor={editor}
          isActive={store.activeId === state.layoutId}
          saving={saving}
          onSave={save}
          onPreview={() => setPreviewOpen(true)}
          onExport={exportLayout}
        />
```

Replace the `Canvas` call:

```tsx
            <Canvas
              editor={editor}
              weather={weather}
              now={now}
              album={layoutAlbum}
              night={store.schedule.night}
              nightPreview={nightPreview}
              overlay={overlay}
              onOverlayChange={setOverlay}
              onDrop={addItem}
            />
```

with:

```tsx
            <Canvas
              editor={editor}
              weather={weather}
              now={now}
              album={layoutAlbum}
              night={store.schedule.night}
              nightPreview={nightPreview}
              overlay={overlay}
              onOverlayChange={setOverlay}
              onToggleNight={() => setNightPreview((value) => !value)}
              onDrop={addItem}
            />
```

Leave the `PreviewOverlay` call with `night={nightPreview ? store.schedule.night : null}` unchanged.

- [ ] **Step 6: Run the targeted tests**

Run:

```bash
npx vitest run tests/widget-bar-state.test.ts tests/editor-visual-consistency.test.ts
```

Expected: PASS.

- [ ] **Step 7: Run the full checks**

Run:

```bash
pnpm test
pnpm build
```

Expected: `pnpm test` passes with no failing source-shape tests. `pnpm build` completes with no TypeScript errors and no new Turbopack warnings.

- [ ] **Step 8: Commit**

```bash
git add components/editor/top-bar.tsx components/editor/canvas.tsx components/editor/editor.tsx tests/widget-bar-state.test.ts tests/editor-visual-consistency.test.ts
git commit -m "Move Night preview toggle onto the canvas"
```

### Task 3: Supersede the older placement docs

**Files:**
- Modify: `docs/superpowers/specs/2026-11-08-frame-editor-ui-redesign-design.md:1`
- Modify: `docs/superpowers/plans/2026-11-08-widget-panel-hierarchy.md:1`
- Modify: `docs/superpowers/plans/2026-11-08-frame-editor-ui-redesign.md:1`

- [ ] **Step 1: Add the spec supersession note**

In `docs/superpowers/specs/2026-11-08-frame-editor-ui-redesign-design.md`, insert this line directly after `# Frame Editor UI Redesign Design` and before the existing blank line:

```md
> **Superseded placement:** The Night preview control now sits beside Safe area in the canvas control strip under the [2026-11-30 canvas Night toggle placement spec](./2026-11-30-canvas-night-toggle-placement-design.md). Older references to the top-bar toggle are historical.
```

Keep the existing body text unchanged.

- [ ] **Step 2: Add plan supersession notes**

In `docs/superpowers/plans/2026-11-08-widget-panel-hierarchy.md`, insert this line directly after `# Widget Panel Hierarchy Refinement Implementation Plan`:

```md
> **Superseded placement:** The Night preview control now sits beside Safe area in the canvas control strip under the [2026-11-30 canvas Night toggle placement spec](../specs/2026-11-30-canvas-night-toggle-placement-design.md). Older instructions to put Night in the top bar are historical.
```

In `docs/superpowers/plans/2026-11-08-frame-editor-ui-redesign.md`, insert this line directly after `# Frame Editor UI Redesign Implementation Plan`:

```md
> **Superseded placement:** The Night preview control now sits beside Safe area in the canvas control strip under the [2026-11-30 canvas Night toggle placement spec](../specs/2026-11-30-canvas-night-toggle-placement-design.md). Older instructions to put Night in the top bar are historical.
```

- [ ] **Step 3: Verify the notes and commit**

Run:

```bash
grep -R "Superseded placement" docs/superpowers/specs/2026-11-08-frame-editor-ui-redesign-design.md docs/superpowers/plans/2026-11-08-widget-panel-hierarchy.md docs/superpowers/plans/2026-11-08-frame-editor-ui-redesign.md
```

Expected: one matching line from each of the three files.

```bash
git add docs/superpowers/specs/2026-11-08-frame-editor-ui-redesign-design.md docs/superpowers/plans/2026-11-08-widget-panel-hierarchy.md docs/superpowers/plans/2026-11-08-frame-editor-ui-redesign.md
git commit -m "Docs: supersede top-bar Night placement"
```

### Task 4: Capture the after proof and finish verification

**Files:**
- Create (untracked evidence): `.artifacts/night-toggle/night-after.png`, `.artifacts/night-toggle/after-mobile/localhost-before-*.png`

- [ ] **Step 1: Confirm the after editor is reachable**

Run:

```bash
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3100/
```

Expected: `200`. Use the auth-free dev server started in Task 1; if it stopped, restart it with the Task 1 command and confirm process ownership before capturing.

- [ ] **Step 2: Capture the desktop after state**

Run:

```bash
npx @vercel/before-and-after http://localhost:3100/ http://localhost:3100/ --size 1440x900 -o .artifacts/night-toggle/after
cp "$(ls -t .artifacts/night-toggle/after/localhost-before-*.png | head -n 1)" .artifacts/night-toggle/night-after.png
```

Expected: `.artifacts/night-toggle/night-after.png` shows Night beside Safe area and no Night button in the header.

- [ ] **Step 3: Capture the narrow after state**

Run:

```bash
npx @vercel/before-and-after http://localhost:3100/ http://localhost:3100/ --mobile -o .artifacts/night-toggle/after-mobile
```

Expected: the newest `.artifacts/night-toggle/after-mobile/localhost-before-*.png` shows the Moon icon without the `Night` label and no broken wrapping of the guide strip.

- [ ] **Step 4: Generate the PR-ready markdown**

Run:

```bash
npx @vercel/before-and-after .artifacts/night-toggle/night-before.png .artifacts/night-toggle/night-after.png --markdown
```

Expected: a markdown table with uploaded before/after images. Save this output for the PR body.

- [ ] **Step 5: Confirm interactive behavior in the browser**

In the editor at `http://localhost:3100/`:

1. Select Safe area, then click Night. Confirm both remain active and the canvas dims into night mode.
2. Click Preview. Confirm the full-screen overlay uses the same night simulation.
3. Narrow the viewport below the `sm` breakpoint. Confirm the Night button shows only the Moon icon and keeps `aria-label="Night preview"`.
4. Compare the Night button with the guide strip at wide and narrow widths. Confirm both have the same 32px outer height.

Expected: all four checks pass.

- [ ] **Step 6: Re-run the repo checks**

Run:

```bash
pnpm test
pnpm build
```

Expected: both commands pass after all edits and docs changes.
