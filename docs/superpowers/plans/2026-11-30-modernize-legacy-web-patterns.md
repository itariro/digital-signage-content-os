# Modern Web Patterns Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace 11 verified legacy web platform patterns with native equivalents across the repo.

**Architecture:** No new modules or abstractions. Each call site receives a one-for-one replacement from the retrieved Modern Web Guidance guides. The `controls.tsx` Enter handler gains the Safari IME fallback that the guide requires; the map-art promise drops its mutable resolver variable because `Promise.withResolvers()` supplies a stable `resolve` function.

**Tech Stack:** Next.js 16.4.5, React 19.3.1, TypeScript 5.7.3 (`lib: ["dom", "dom.iterable", "esnext"]`), Vitest 5.1.0, pnpm 12.3.4, Node 22.14.0, modern-web-guidance skill version `2026_11_16-268fb9ea`.

---

## File structure

Modified files only:

- `components/editor/controls.tsx` - IME-safe Enter handling for the image URL field.
- `components/editor/inspector.tsx` - immutable sort for widget distribution.
- `components/editor/layers-panel.tsx` - immutable reverse for layer order.
- `components/map-art/map-art-studio.tsx` - deferred promise for camera settle tracking.
- `lib/backup/index.ts` - immutable sort for backup rotation.
- `lib/canvas/clock.ts` - immutable sort for clock samples.
- `lib/engine/selector.ts` - immutable sort for layout scoring.
- `lib/schedule.ts` - immutable sort for weekday labels.
- `lib/text-effects.ts` - immutable sort for gradient stops.
- `lib/kiosk/config.ts` - native deep clone for config redaction and writes.

Evidence files are written outside the repo, under `/private/var/folders/3x/vty317751d9dtvqpsjpvygzc0000gn/T/opencode/`.

---

### Task 0: Capture the before state

**Files:** none

- [ ] **Step 1: Scan the clean worktree**

Run:

```bash
npx -y modern-web-guidance@latest legacy-scan . --json > /private/var/folders/3x/vty317751d9dtvqpsjpvygzc0000gn/T/opencode/baseline-scan.json
```

Expected: `"totalFindings": 11` with findings in the ten files listed above (`lib/kiosk/config.ts` has two).

- [ ] **Step 2: Capture baseline checks**

Run:

```bash
pnpm test > /private/var/folders/3x/vty317751d9dtvqpsjpvygzc0000gn/T/opencode/baseline-test.txt 2>&1
pnpm exec tsc --noEmit > /private/var/folders/3x/vty317751d9dtvqpsjpvygzc0000gn/T/opencode/baseline-tsc.txt 2>&1
```

Expected: 186 test files passed, 3 skipped; 1318 tests passed, 7 skipped. `baseline-tsc.txt` is empty (exit 0).

---

### Task 1: Guard the URL Enter handler against IME composition

**Files:**
- Modify: `components/editor/controls.tsx:594-599`

- [ ] **Step 1: Confirm the current handler**

Run:

```bash
grep -n "if (event.key === 'Enter')" components/editor/controls.tsx
```

Expected: line 595 with no composition check nearby.

- [ ] **Step 2: Replace the handler**

Replace:

```tsx
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  applyUrl()
                }
              }}
```

with:

```tsx
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  if (event.nativeEvent.isComposing || event.keyCode === 229) return
                  applyUrl()
                }
              }}
```

Keep `event.preventDefault()` before the early return. The Apply button at line 604 remains the native submit path. This matches the existing guard in `components/editor/album-detail.tsx:371`.

- [ ] **Step 3: Verify the guard**

Run:

```bash
grep -n "nativeEvent.isComposing" components/editor/controls.tsx
pnpm exec tsc --noEmit
```

Expected: one matching line; typecheck exits 0 with no output.

- [ ] **Step 4: Commit**

```bash
git add components/editor/controls.tsx
git commit -m "fix(editor): guard URL Enter against IME composition"
```

---

### Task 2: Modernize frontend array and promise patterns

**Files:**
- Modify: `components/editor/inspector.tsx:447`
- Modify: `components/editor/layers-panel.tsx:13`
- Modify: `components/map-art/map-art-studio.tsx:344-350`

- [ ] **Step 1: Replace the copy-then-sort in inspector**

Replace:

```ts
    const sorted = [...selection].sort((a, b) => a[axis] - b[axis])
```

with:

```ts
    const sorted = selection.toSorted((a, b) => a[axis] - b[axis])
```

- [ ] **Step 2: Replace the copy-then-reverse in layers panel**

Replace:

```ts
  const ordered = [...widgets].reverse()
```

with:

```ts
  const ordered = widgets.toReversed()
```

- [ ] **Step 3: Replace the deferred promise in map art studio**

Replace:

```ts
    let resolveMove: (() => void) | undefined
    const move = new Promise<void>((resolve) => { resolveMove = resolve })
    let timeout = 0
    const finish = () => {
      window.clearTimeout(timeout)
      resolveMove?.()
      resolveMove = undefined
```

with:

```ts
    const { promise: move, resolve: resolveMove } = Promise.withResolvers<void>()
    let timeout = 0
    const finish = () => {
      window.clearTimeout(timeout)
      resolveMove()
```

The `resolveMove = undefined` line is removed because the destructured `resolve` is a stable function and resolving a settled promise twice has no effect. Lines after `resolveMove()` (`map.off(...)`, the `pendingCityMove` check, `pendingCityMove.current = move`, `map.once(...)`, the timeout, `map.flyTo`, and `return finish`) stay unchanged.

- [ ] **Step 4: Verify frontend replacements**

Run:

```bash
grep -n "toSorted\|toReversed\|withResolvers" components/editor/inspector.tsx components/editor/layers-panel.tsx components/map-art/map-art-studio.tsx
grep -n "resolveMove = undefined\|new Promise<void>" components/map-art/map-art-studio.tsx
pnpm exec tsc --noEmit
```

Expected: three matches in the first command, no matches in the second, typecheck exits 0.

- [ ] **Step 5: Commit**

```bash
git add components/editor/inspector.tsx components/editor/layers-panel.tsx components/map-art/map-art-studio.tsx
git commit -m "refactor: use native immutable array and promise APIs in editor"
```

---

### Task 3: Modernize shared and server library patterns

**Files:**
- Modify: `lib/backup/index.ts:7`
- Modify: `lib/canvas/clock.ts:51`
- Modify: `lib/engine/selector.ts:23`
- Modify: `lib/schedule.ts:69`
- Modify: `lib/text-effects.ts:16`
- Modify: `lib/kiosk/config.ts:100,106`

- [ ] **Step 1: Replace copy-then-sort in backup rotation**

Replace:

```ts
  const sorted = [...files].sort((a, b) => a.mtime - b.mtime)
```

with:

```ts
  const sorted = files.toSorted((a, b) => a.mtime - b.mtime)
```

- [ ] **Step 2: Replace copy-then-sort in clock sampling**

Replace:

```ts
  const lowRtt = [...recent].sort((a, b) => a.rttMs - b.rttMs).slice(0, 4)
```

with:

```ts
  const lowRtt = recent.toSorted((a, b) => a.rttMs - b.rttMs).slice(0, 4)
```

- [ ] **Step 3: Replace copy-then-sort in layout selection**

Replace:

```ts
  const sorted = [...candidates].sort((a, b) => {
```

with:

```ts
  const sorted = candidates.toSorted((a, b) => {
```

Keep the comparator body and the "input array is never mutated" comment unchanged.

- [ ] **Step 4: Replace copy-then-sort in day descriptions**

Replace:

```ts
  const sorted = [...days].sort()
```

with:

```ts
  const sorted = days.toSorted()
```

- [ ] **Step 5: Replace copy-then-sort in gradient stops**

Replace:

```ts
    const stops = [...g.stops].sort((a, b) => a.position - b.position).map(s => `${s.color} ${s.position}%`).join(', ')
```

with:

```ts
    const stops = g.stops.toSorted((a, b) => a.position - b.position).map(s => `${s.color} ${s.position}%`).join(', ')
```

- [ ] **Step 6: Replace JSON deep clones in kiosk config**

Replace:

```ts
  const copy: KioskConfig = JSON.parse(JSON.stringify(config))
```

with:

```ts
  const copy = structuredClone(config)
```

Replace:

```ts
  const next = JSON.parse(JSON.stringify(config)) as KioskConfig
```

with:

```ts
  const next = structuredClone(config)
```

`KioskConfig` contains only strings, numbers, booleans, a nested `standby` object, and `secrets: Record<string, string>`. There is no `toJSON`, proxy, function, or deliberate JSON normalization, so the guide's structuredClone drop conditions do not apply.

- [ ] **Step 7: Verify library replacements**

Run:

```bash
grep -RIn "\[\.\.\..*\]\.sort\|\.reverse()\|JSON.parse(JSON.stringify" lib/backup lib/canvas/clock.ts lib/engine/selector.ts lib/schedule.ts lib/text-effects.ts lib/kiosk/config.ts
pnpm exec tsc --noEmit
```

Expected: no matches in the first command, typecheck exits 0.

- [ ] **Step 8: Commit**

```bash
git add lib/backup/index.ts lib/canvas/clock.ts lib/engine/selector.ts lib/schedule.ts lib/text-effects.ts lib/kiosk/config.ts
git commit -m "refactor: use native clone and immutable array APIs in shared libs"
```

---

### Task 4: Prove and assemble evidence

**Files:** none

- [ ] **Step 1: Run the repo checks**

```bash
pnpm test > /private/var/folders/3x/vty317751d9dtvqpsjpvygzc0000gn/T/opencode/after-test.txt 2>&1
pnpm exec tsc --noEmit > /private/var/folders/3x/vty317751d9dtvqpsjpvygzc0000gn/T/opencode/after-tsc.txt 2>&1
pnpm build > /private/var/folders/3x/vty317751d9dtvqpsjpvygzc0000gn/T/opencode/after-build.txt 2>&1
```

Expected: same test counts as baseline, empty typecheck output, build exits 0.

- [ ] **Step 2: Re-run the legacy scan**

```bash
npx -y modern-web-guidance@latest legacy-scan . --json > /private/var/folders/3x/vty317751d9dtvqpsjpvygzc0000gn/T/opencode/after-scan.json
```

Expected: `"totalFindings": 0`.

- [ ] **Step 3: Write the before/after evidence table**

Use the two scan JSON files and the check logs to produce:

```markdown
| Evidence | Before | After |
| --- | --- | --- |
| `legacy-scan` findings | 11 | 0 |
| `pnpm test` | 186 files / 1318 tests passed | 186 files / 1318 tests passed |
| `pnpm exec tsc --noEmit` | exit 0 | exit 0 |
| `pnpm build` | not captured on main | exit 0 |
```

Save the table to `/private/var/folders/3x/vty317751d9dtvqpsjpvygzc0000gn/T/opencode/evidence-table.md`.

- [ ] **Step 4: Rebase and rerun checks**

```bash
git fetch origin
git rebase origin/main
pnpm test
pnpm exec tsc --noEmit
```

Expected: rebase succeeds with no conflicts; checks still pass.

- [ ] **Step 5: Push and open the PR**

```bash
git push -u origin agent/modern-web-patterns-1130b
gh pr create --title "refactor: replace legacy web platform patterns with native APIs" --body-file /private/var/folders/3x/vty317751d9dtvqpsjpvygzc0000gn/T/opencode/pr-body.md
```

The PR body must include the evidence table from Step 3, a short list of the eleven replacements, and a risk note that the behavior is unchanged on the selected modern browser and Node 22 runtime. Run the title and body through `/unslop` before posting.

- [ ] **Step 6: Run greploop**

```bash
/greploop
```

Expected: Greptile reports 5/5 with zero unresolved comments. If it reports less, fix each actionable comment, commit, push, and repeat until the exit condition is met.

---

## Self-review

- Every finding in the baseline scan has a task: IME (Task 1), four frontend array/promise findings (Task 2), seven shared lib findings (Task 3).
- No placeholders, no "similar to" steps, no undefined helpers.
- Types and names match the existing code: `KioskConfig`, `resolveMove`, `move`, `pendingCityMove`, `ScoredCandidate`, `Widget`, `TextFill`.
- The only deliberate semantic change is removing `resolveMove = undefined`; promise resolution is idempotent, so this does not change observable behavior.
