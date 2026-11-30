# Vercel console deployment design

Date: 2026-11-30

Status: approved by the user, pending written spec review

Target: Vercel project `lockscreen-editor-design` (`prj_KFvcEyeWt7bF0LATwAwagc4AD7Z4`)

Working branch: `deploy/vercel-console-1130a`, based on `origin/main` at `408ecfa32f9ca8e0c8a397b2941efdd68996b047`

## Goal

Prepare and perform a production Vercel deployment of the hosted console from merged `main`. The repository change is one runbook document. Vercel receives the missing `CLERK_SECRET_KEY` and a locally generated `CONSOLE_ADMIN_TOKEN` in Production only. The existing Neon Postgres database is migrated explicitly before the deploy. The deployment is accepted only after full runtime smoke checks pass.

## Current facts

- PR #70 merged at `d1f2abdcd072f499868f81063de5b53a96aceea8`. PR #71 is also present in `origin/main`.
- `vercel whoami` reports `itariro`, and the target project is reachable with the Vercel CLI.
- Production Vercel env already has `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `FRAME_MODE`, `NEON_AUTH_BASE_URL`, `NEON_PROJECT_ID`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, and the Neon connection variables. These values stay unchanged.
- `CLERK_SECRET_KEY` and `CONSOLE_ADMIN_TOKEN` were missing from Vercel at design time.
- `CONSOLE_ADMIN_ROLE` was unset at design time and must remain unset.
- Console mode uses Postgres. Runtime migrations run only in SQLite instance mode, so Postgres migrations need an explicit pre-deploy command.
- Postgres migration files are `drizzle/0000_pale_mercury.sql` through `drizzle/0008_command_delivery.sql`.
- Baseline in this worktree is clean: `npm test` passed 1321 tests with 7 skipped, and `npm run build` succeeded.
- `clerk doctor --json` found a stale CLI, an expired or invalid stored token, and no production instance configured for the linked app. The user will fix these before secret retrieval.

## Decisions

| Decision | Choice |
| --- | --- |
| Migration mechanism | Explicit `pnpm exec drizzle-kit migrate` against the existing Neon database |
| Admin token target | Production only |
| Missing Clerk secret | Fetch from Clerk production instance with `clerk env pull --instance prod --file` into a temporary `0600` file |
| Repository deliverable | Runbook document only, no helper script or app code |
| Deploy timing | After the runbook PR merges, from a clean worktree at the updated `origin/main` |
| Acceptance gate | Full runtime smoke check |
| Overall approach | Minimal runbook plus direct Vercel and Clerk CLI operations |

## Scope

In scope:

- Add one deployment runbook.
- Add two Production env vars to Vercel without printing, saving, or committing their values.
- Take a Postgres snapshot, run the explicit migration, and record the output.
- Deploy merged `main` to production Vercel.
- Capture before and after evidence and run the full smoke gate.

Out of scope:

- App code changes.
- `vercel.json`, package scripts, or helper scripts.
- Vercel infrastructure as code.
- Rotating or overwriting any existing Vercel value.
- Setting `CONSOLE_ADMIN_ROLE`.
- Changing Clerk instance configuration inside this PR.

## Repository change

Create `docs/vercel-console-deployment.md`.

The runbook will contain:

- Target project, owner, baseline commit, and prerequisites.
- Clerk CLI health check and the requirement to stop if auth or production instance setup is broken.
- Exact commands for retrieving `CLERK_SECRET_KEY`, generating `CONSOLE_ADMIN_TOKEN`, and adding both to Production.
- A rule that temporary env files use mode `0600` and are deleted after use.
- A rule that no secret value is printed, committed, or copied into evidence.
- The exact `pg_dump`, migration, verification, deploy, smoke, and rollback commands.
- A checklist for recording evidence paths and results.

No existing document needs to change. No app code needs to change.

## Env and secret handling

Add exactly two Production variables.

`CLERK_SECRET_KEY` comes from the linked Clerk app production instance. Pull keys with `clerk env pull --instance prod --file` into a temporary `0600` file, parse `CLERK_SECRET_KEY` into a shell variable, delete the temp file, and pipe the value directly into `vercel env add CLERK_SECRET_KEY production`. The parsed value is never displayed or written to evidence.

`CONSOLE_ADMIN_TOKEN` is generated locally with Node crypto as 48 random bytes encoded as base64url. Pipe it directly into `vercel env add CONSOLE_ADMIN_TOKEN production`. Sensitive values cannot be read back from Vercel, so keep the new token in a temporary `0600` file outside the repo and evidence directory until the authenticated smoke check finishes, then delete it. Unset both shell variables after use.

Do not use `--force` on `vercel env add`. Record whether each variable already exists before adding anything. An existing `CLERK_SECRET_KEY` is not overwritten: retrieve the Clerk production value as the source of truth, but do not claim it matches Vercel. An existing `CONSOLE_ADMIN_TOKEN` is not reused or overwritten silently: removal and replacement require explicit user approval, after which the new value is retained for the smoke check. Leave `CONSOLE_ADMIN_ROLE` unset.

## Migration and deploy sequence

1. Verify a clean checkout at the current `origin/main`, install with `pnpm install --frozen-lockfile`, rerun `npm test`, and rerun `npm run build`.
2. Run `clerk doctor --json`. Stop unless auth is valid and the mural app has a production instance.
3. Add the two Production env vars using the stdin flow described above.
4. Verify with a redacted `vercel env ls --project lockscreen-editor-design --format json` summary that both vars exist in Production and no existing var changed target.
5. Pull Production env into a temporary `0600` file with `vercel env pull`, take a snapshot with a PostgreSQL 18-compatible `pg_dump`, verify the snapshot, run `pnpm exec drizzle-kit migrate`, record the output, and delete the temp file. A failed dump or migration stops the sequence before any later step.
6. After the runbook PR merges, resolve the production alias to its current deployment for rollback, then create a fresh worktree from the updated `origin/main` and install dependencies there. Because the step 5 migration can run before newer commits land, compare every migration in that worktree's journal with the database and stop before deploy if any is missing. Any failed check stops the sequence before deploy.
7. Run `vercel deploy --project lockscreen-editor-design --prod --yes --logs` from that worktree, record the deployment URL and build result.
8. Run the smoke gate with the retained token and save redacted output. The gate command preserves a failing exit status after cleanup.

## Verification and evidence

The smoke gate checks:

- Migration state: the Drizzle migrations table contains the expected applied migrations, including `0008_command_delivery`.
- Public API: `GET /api/time` returns 200 and `Cache-Control: no-store`.
- Console UI: an unauthenticated request to `/console` redirects to Clerk sign-in.
- Admin gate: `GET /api/instances` returns 401 without a token and 200 with `x-admin-token` set to the locally held token. Only status codes and sanitized body summaries are recorded.

Evidence is stored outside the repo:

- Before and after redacted `vercel env ls --format json` summaries containing key, type, and target only.
- Baseline `npm test` and `npm run build` logs.
- `pg_dump` completion note and migration output.
- Deploy JSON and build log.
- Smoke command status codes and sanitized body summaries.

No token, database URL, or other secret value goes into evidence files or chat. There is no visible UI diff to capture with a before and after image pair.

## Risks and rollback

The production migration is the main risk. Take a `pg_dump` snapshot before migrating and stop if the migration fails. Restore the database from that snapshot only with explicit user approval.

If the deployment is unhealthy, roll back to the previous Vercel deployment with `vercel rollback <previous-deployment-url>`. Do not reverse migrations unless the user explicitly chooses to restore the database.

Env mistakes are limited by targeting Production only and never using `--force`. If a wrong secret is added, remove that exact variable and add a new value after review. Because sensitive values cannot be read back, replacing `CONSOLE_ADMIN_TOKEN` needs explicit user approval, and a lost token file means the variable must be rotated before the smoke gate can run.

The runbook is blocked if Clerk CLI auth or production instance setup is still broken. The repo workflow is blocked if Greptile remains unauthenticated, because the required 5/5 with zero unresolved comments cannot be reached.

## Acceptance criteria

- The runbook PR passes repo checks.
- Greptile reports 5/5 with zero unresolved comments on the runbook PR.
- The runbook PR merges.
- Both missing Production env vars exist without any existing value changed.
- The Postgres migration completes against the existing Neon database.
- A production deploy succeeds from the merged `origin/main`.
- Every smoke check passes with redacted evidence saved.
- No secret value appears in chat, commit history, evidence files, or the runbook.
