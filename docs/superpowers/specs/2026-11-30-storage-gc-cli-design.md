# Mural storage GC, OS cleanup, and installed-runtime shrinking

## Context

Mural runs on Dell Wyse 3040 thin clients with an 8 GB eMMC shared with the operating system. The current design prevents disk wear and update failures by keeping logs and browser cache in RAM, capping the journal, using zram, and rebooting daily. It does not reclaim space. Update staging, versioned backups, runtime snapshots, database backups, uploads, media, canvas assets, and OS caches can accumulate without a shared retention policy.

The kiosk CLI has diagnostics and update commands, but no storage command. `doctor` is read-only. `status` reports service state. There is no disk usage report, dry-run cleanup plan, or deletion command. The update spec calls for a free-space check before staging, but `applyUpdate` currently goes straight to staging creation.

The app is named mural, stylized as lowercase `mural`. New CLI entry points use that name. Renaming the existing `kiosk` binary, paths, types, and functions is a separate rebrand effort. This spec does not do that rename.

OS cleanup is part of this work. The installer adds BleachBit from Debian as a system dependency. The mural CLI controls it through a fixed allowlist instead of exposing general cleanup options to operators.

## Goals

- Add manual CLI tools for reporting disk use and reclaiming space from the app and the OS.
- Give operators a dry run that lists every deletion candidate before any file changes.
- Reclaim runtime artifacts first, then OS caches, then orphaned or expired content under explicit retention rules.
- Keep 2 GiB of free space on 8 GB devices so update staging has room to install production dependencies before the app switch.
- Shrink the installed runtime under `/opt/dscos` and update staging without deleting repository source files.
- Keep a single, testable storage service behind a thin CLI boundary.

## Non-goals

- Renaming the existing `kiosk` surface. That belongs to the rebrand spec.
- Adding a background GC timer or daemon. Every command is operator-run.
- Deleting live, referenced content or the live database.
- Removing installed OS packages or changing the device image.
- Reworking the display editor or any UI surface.
- Deleting source files from the development repository.
- Bundling BleachBit into the app release.
- Running BleachBit shredding, free-space wiping, or `--all-but-warning`.

## Decisions

- Commands are `mural storage report`, `mural storage gc --dry-run`, and `mural storage gc --yes`. All support `--json`.
- A `mural` launcher dispatches to the current CLI runner. The legacy `kiosk` binary stays unchanged. No `kiosk storage` alias is added in this spec.
- GC is manual only. No new timer, service, or scheduled task is installed.
- The default free-space target is 2 GiB on 8 GB devices. For another filesystem size, the target is 20 percent of total size, capped at 2 GiB.
- Delete authority has two tiers. Tier 1 covers derived artifacts and allowlisted OS cleanup. Tier 2 adds orphaned or expired content after a 30-day TTL.
- Apply stops as soon as the free-space target is reached. It does not delete more than needed.
- Default retention is aggressive but safe. Keep the current app and one last-known-good app backup. Drop staging after a successful switch. Keep the newest completed runtime snapshot and completed snapshots younger than 7 days. Keep 3 database backups. Keep 7 days of display history. Keep orphaned content for 30 days.
- Installed-runtime shrinking removes development-only files at package and install time. It never changes working source trees.
- BleachBit is installed by the OS installer from Debian. The storage service calls it only through an allowlist of cleaner IDs resolved from `bleachbit --list-cleaners`. Missing IDs are reported and skipped.
- Browser cache stays RAM-backed and capped. BleachBit does not target it in this spec.

## Architecture

The CLI remains a boundary that parses flags, asks for confirmation, and formats output. It delegates all measurement, planning, and deletion to a new storage service. The service lives in `lib/storage/` and uses `mural` names for its public functions and types.

The service has these units:

- `policy.ts` owns roots, retention windows, the free-space target, the never-delete list, and the BleachBit allowlist.
- `report.ts` measures bytes and file counts by root and reads free space from the filesystem.
- `plan.ts` classifies candidates into tiers and produces a deterministic plan.
- `apply.ts` acquires the lock, revalidates the plan, moves native candidates to trash, calls the OS cleanup adapter, then removes trash contents.
- `types.ts` defines `StorageReport`, `GcCandidate`, `GcPlan`, and `GcResult`.
- `os-cleanup.ts` wraps BleachBit preview and clean calls for allowlisted cleaner IDs.
- `runtime-manifest.ts` defines which installed-runtime files are development-only and safe to exclude.

The release packager and update apply path read `runtime-manifest.ts`. That keeps the report's view of a lean runtime aligned with what packaging actually installs.

## Command surface

`mural storage report [--json]`

Prints free bytes, target bytes, bytes by root, file counts by root, BleachBit availability, and known trash directories. It never writes.

`mural storage gc --dry-run [--json]`

Builds a plan from the same inputs as apply. It prints candidates and projected reclaimed bytes. For BleachBit candidates, it runs `bleachbit --preview` against the allowlist and records the reported bytes. It never writes. It exits 0 even when candidates exist.

`mural storage gc --yes [--json]`

Builds a fresh plan, acquires the exclusive lock, revalidates each native candidate, deletes in tier order, runs the allowlisted BleachBit clean step, and prints the result. Without `--yes`, the command exits 2 and makes no changes.

JSON output uses one stable schema. Each candidate has `path`, `root`, `bytes`, `tier`, `reason`, `ageDays`, and `provider`. `provider` is `native` or `bleachbit`. BleachBit candidates use the cleaner ID as `path` and `bleachbit` as `root`.

Exit codes:

- 0: command completed. Dry run may have candidates.
- 1: runtime error, invalid state, lock contention, or BleachBit unavailable when OS cleanup is requested.
- 2: invalid usage or missing confirmation.
- 3: apply finished with one or more candidate failures.

## Reclaim rules

Tier 1 covers derived artifacts and OS cleanup:

- Update staging directories and tarballs for versions that are not current.
- Completed runtime snapshots older than 7 days, except the newest completed snapshot.
- App backups beyond one last-known-good backup.
- Database backups beyond the 3 newest, while never going below 3 even if `BACKUP_MAX` is lower.
- Display history older than 7 days, using the existing retention rule.
- Canvas state rows for expired deployments with nothing pending.
- apt package cache and temporary files created by the app or installer.
- Known trash directories from a completed earlier plan.
- Allowlisted BleachBit cleaner IDs for temporary files, rotated logs, thumbnail caches, and package-manager cache. The adapter resolves exact IDs from `bleachbit --list-cleaners` on the installed image.

Browser cache, local storage, and the journal are reported but not deleted because they are already RAM-backed and capped. Installed packages are not removed. BleachBit options that warn about data loss, passwords, browser history, or free-space wiping are never included.

Tier 2 covers orphaned or expired content older than 30 days:

- Upload files with no database reference.
- Media files with no frame reference.
- Canvas assets with no active or pending canvas state.
- Asset files with no registry row.

A file with any ambiguous reference is skipped. Terminal sync rows remain because operators need to see conflicts and failed work. Registry rows without files are reported as integrity problems, not deleted as garbage.

The never-delete set is absolute: current `/opt/dscos`, the last-known-good app backup, `state.json`, `lock.db`, incomplete runtime snapshots, `/etc/kiosk/kiosk.conf`, `/etc/dscos/frame.env`, the live database, the minimum backup set, and any referenced content.

## Data flow

1. `report` resolves roots from the same environment variables the runtime uses, then walks each root and reads database references where needed. It calls `bleachbit --list-cleaners` to report available allowlisted IDs.
2. `gc --dry-run` creates a snapshot of candidate metadata. It sorts candidates by tier, then by age, oldest first. OS cleanup candidates are appended at the end of tier 1 so native paths are deleted first.
3. Before each native deletion, apply rechecks path, size, and modified time against the plan. Changed paths are skipped and recorded.
4. Apply acquires the same exclusive lock used by updates. If an update, sync, migration, or snapshot holds it, apply exits 1 without changes.
5. Apply renames each surviving native candidate into a trash directory on the same filesystem. After all renames succeed, it removes the trash contents.
6. Apply runs `bleachbit --clean` with the allowlisted IDs that were present in preview. It records the cleaner IDs and any failure.
7. Result output records removed bytes, skipped candidates, failures, BleachBit cleaner IDs used, and free bytes after cleanup.

If power is lost after rename, the next `report` lists pending trash. The next successful `gc --yes` removes it after rechecking the saved plan manifest. Nothing is left half-unlinked.

## Installed-runtime shrinking

Packaging excludes `node_modules`, `.git`, `.next/cache`, docs, tests, test fixtures, examples, source maps, and editor config from the release archive. Update apply installs production dependencies with the frozen lockfile before switching the app.

The installed tree keeps everything needed to start the service, serve API routes, render the app, run migrations, and execute the CLI. It drops development-only files listed in `runtime-manifest.ts`. Repository source trees are not touched.

The storage report measures installed runtime bytes using the same manifest. That lets operators see whether a deployed app matches the lean target.

BleachBit is added as an apt dependency in the installer. Its installed footprint is measured alongside runtime shrinking. It stays only if the total installed footprint after packaging changes and BleachBit is smaller than the before-proof footprint. Otherwise the fallback is to remove BleachBit and keep the native cleanup set.

## Error handling and safety

- Dry run and report do not write.
- Apply requires `--yes` and an exclusive lock.
- Ambiguous references win. A candidate is skipped unless every check says it is safe.
- Per-candidate failures do not stop the tier. The command continues and exits 3 if any deletion failed.
- A BleachBit clean failure is a candidate failure. It does not undo native deletions.
- A lock timeout is an error, not a retry loop.
- The CLI prints rejected candidates with their reason in both text and JSON output.
- No cleanup path calls `rm -rf` on a root directory. Every native target must match a planned candidate path.
- No BleachBit command uses wildcards, `--all-but-warning`, `--preset`, `--overwrite`, `--shred`, or `--wipe-empty-space`.
- Destructive behavior follows the existing `--yes` convention used by reset and uninstall.

## Evidence and testing

Before proof is captured from a seeded fixture and a local production build:

- `mural storage report --json` baseline.
- Installed runtime bytes for the current packaging flow.
- Release archive bytes for the current packaging flow.
- Free-space number from the fixture filesystem.
- BleachBit cleaner list and preview output for the allowlisted IDs.

After proof uses the same fixture after dry run and apply:

- Plan and result JSON pairs.
- Report JSON showing free space at or above target.
- Candidate list with bytes reclaimed by root, tier, and provider.
- Installed runtime and release archive bytes after packaging changes.
- BleachBit clean output and the exact cleaner IDs used.

Tests cover:

- Root resolution and byte accounting from fixture directories.
- Tier 1 and tier 2 classification, including boundary ages.
- Every never-delete rule.
- Ambiguous reference handling for assets, uploads, media, and canvas hashes.
- Backup floors and retention windows.
- Dry run making no writes.
- Apply refusing without `--yes`.
- Lock contention.
- Two-phase rename and trash removal.
- Partial failure exit code and skipped candidate reporting.
- BleachBit allowlist resolution, missing cleaner handling, preview parsing, and clean invocation with a fake executable.
- Rejection of forbidden BleachBit options.
- JSON schema stability.
- Release packaging exclusions and production-only dependency install.

The repo checks remain `pnpm test`, `pnpm build`, and the release package/check scripts in `package.json`.

Real Wyse 3040 verification is a release gate. Fixtures prove logic, but only a device run proves eMMC behavior, install layout, BleachBit's Debian cleaner IDs, and free-space headroom under a real update.

## Documentation and rollout

Operator docs gain a storage section covering report, dry run, apply, retention, exit codes, BleachBit's role, and interrupted trash recovery. Existing update docs gain the free-space target and the fact that GC shares the update lock. Installer docs list BleachBit as a system dependency and explain that it has no UI path in mural.

Docs keep current `kiosk` paths, file names, and legacy commands until the rebrand task. New storage text uses lowercase `mural`.

Rollout order:

1. Report and dry run only, including BleachBit preview.
2. Tier 1 apply with the never-delete set and lock.
3. Tier 2 apply behind explicit TTL and dry-run evidence.
4. Installed-runtime shrink changes in packaging.
5. Device verification before release.

## Risks

- Deleting a file that a stale database row still needs. Mitigated by reference checks, ambiguity skipping, and two-phase trash.
- GC running during an update or sync. Mitigated by the shared exclusive lock.
- Aggressive retention removing a useful rollback target. Mitigated by keeping one last-known-good app backup and the newest completed runtime snapshot.
- Installed-runtime pruning removing a file needed at boot. Mitigated by the explicit runtime manifest, packaging tests, and device verification.
- BleachBit cleaning more than intended. Mitigated by pinned allowlist IDs, preview first, fake-executable tests, and banning wildcard or broad options.
- BleachBit package footprint offsetting the shrink work. Mitigated by measuring installed bytes and keeping the native cleanup fallback.
- Command naming drifting from the rebrand. Mitigated by using `mural` for every new name and leaving the full rename to its own spec.
