# Vercel Console Deployment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a deployment runbook, prepare Vercel env and the Neon Postgres migration, deploy merged `main`, and verify production with full smoke evidence.

**Architecture:** The only repository change is one runbook document. All secret handling happens locally through the Clerk and Vercel CLIs, with values piped directly into Vercel and never printed. Postgres migrations run explicitly before deployment because console mode does not migrate at runtime. Deployment happens only after the runbook PR merges.

**Tech Stack:** Vercel CLI 58, Clerk CLI, Node 22, pnpm 12, Drizzle Kit 0.31, PostgreSQL `pg_dump`, Node `pg`, Node `fetch`.

---

## File structure

- Create: `docs/vercel-console-deployment.md`. This is the operator runbook. It owns the exact deployment, verification, and rollback sequence.
- Evidence outside the repo: `/private/var/folders/3x/vty317751d9dtvqpsjpvygzc0000gn/T/opencode/vercel-console-deploy-evidence/`. This holds redacted command output only.
- Deploy worktree outside the repo: `/private/var/folders/3x/vty317751d9dtvqpsjpvygzc0000gn/T/opencode/vercel-console-main-deploy`. This holds a clean checkout of merged `origin/main` for the production deploy.

No app code, package scripts, `vercel.json`, or helper scripts are created or modified.

---

### Task 1: Add the deployment runbook

**Files:**
- Create: `docs/vercel-console-deployment.md`
- Test: none, because this task adds documentation only. Validation is exact string checks plus repo checks in Task 5.

- [ ] **Step 1: Write `docs/vercel-console-deployment.md` with this exact content**

````markdown
# Vercel console deployment runbook

Target project: `lockscreen-editor-design` (`prj_KFvcEyeWt7bF0LATwAwagc4AD7Z4`)

Production alias used for smoke checks: `https://mural.mudhumeni.africa`

Evidence directory used by this runbook: `/private/var/folders/3x/vty317751d9dtvqpsjpvygzc0000gn/T/opencode/vercel-console-deploy-evidence`

Never print, commit, or copy a secret value into evidence. Temporary env files use mode `0600` and are deleted after use.

## 1. Preconditions

Run these checks and stop if any check fails:

```bash
git status --porcelain
git branch --show-current
clerk --version
clerk doctor --json
greptile whoami
vercel whoami
```

Expected:

- Git status is empty and the branch is `deploy/vercel-console-1130a`.
- `clerk doctor --json` reports valid authentication and a reachable mural app with a production instance.
- `greptile whoami` reports a signed-in account.
- `vercel whoami` reports `itariro`.

The user handles Clerk re-authentication and production instance setup outside this runbook. The user handles Greptile login outside this runbook.

## 2. Capture the before state

```bash
EVIDENCE_DIR=/private/var/folders/3x/vty317751d9dtvqpsjpvygzc0000gn/T/opencode/vercel-console-deploy-evidence
mkdir -p "$EVIDENCE_DIR"
umask 077

env_summary() {
  node -e 'const fs=require("fs"); const t=fs.readFileSync(process.argv[1],"utf8"); const d=JSON.parse(t.slice(t.search(/[\[{]/))); const rows=d.envs||[]; process.stdout.write(JSON.stringify(rows.map((r)=>({key:r.key,type:r.type,target:r.target})),null,2)+"\n")' "$1"
}

vercel env ls --project lockscreen-editor-design --format json > "$EVIDENCE_DIR/env-before.raw.json" 2>&1
env_summary "$EVIDENCE_DIR/env-before.raw.json" > "$EVIDENCE_DIR/env-before.txt"
rm -f "$EVIDENCE_DIR/env-before.raw.json"

vercel inspect lockscreen-editor-design-r5pub780j-itariros-projects.vercel.app > "$EVIDENCE_DIR/deploy-before.txt" 2>&1
```

Record whether `CLERK_SECRET_KEY` and `CONSOLE_ADMIN_TOKEN` appear in `env-before.txt`, and confirm every existing variable is listed for its current targets. Section 3 branches on that presence. Never overwrite or silently reuse an existing value.

## 3. Add Production env vars

Use stdin so no secret appears in command history, logs, or chat. Do not use `--force`. Treat the two variables separately because a sensitive value cannot be read back from Vercel, so presence in Vercel does not prove a local copy matches it.

```bash
has_env() {
  grep -q "\"key\": \"$1\"" "$EVIDENCE_DIR/env-before.txt"
}

CLERK_ENV_FILE="$EVIDENCE_DIR/clerk-production.env"
if has_env CLERK_SECRET_KEY; then
  echo "CLERK_SECRET_KEY already exists in Vercel. Not overwriting."
  echo "Pull the Clerk production value only as the source of truth; do not claim it matches Vercel."
else
  clerk env pull --instance prod --file "$CLERK_ENV_FILE"
  CLERK_SECRET_KEY="$(awk -F= '$1 == "CLERK_SECRET_KEY" { sub(/^[^=]*=/, ""); print; exit }' "$CLERK_ENV_FILE")"
  rm -f "$CLERK_ENV_FILE"
  if [ -z "$CLERK_SECRET_KEY" ]; then
    echo "CLERK_SECRET_KEY missing from Clerk production keys"
    exit 1
  fi
  if ! printf %s "$CLERK_SECRET_KEY" | vercel env add CLERK_SECRET_KEY production --project lockscreen-editor-design --sensitive --yes; then
    echo "Failed to add CLERK_SECRET_KEY; stopping."
    unset CLERK_SECRET_KEY
    exit 1
  fi
  unset CLERK_SECRET_KEY
fi

CONSOLE_TOKEN_FILE="${TMPDIR:-/tmp}/vercel-console-admin-token"
if has_env CONSOLE_ADMIN_TOKEN; then
  if [ "${CONSOLE_ADMIN_TOKEN_ROTATE:-0}" != "1" ]; then
    echo "CONSOLE_ADMIN_TOKEN already exists and sensitive values cannot be read back."
    echo "Set CONSOLE_ADMIN_TOKEN_ROTATE=1 only with explicit user approval to remove and replace it."
    exit 1
  fi
  if ! vercel env rm CONSOLE_ADMIN_TOKEN production --project lockscreen-editor-design --yes; then
    echo "Failed to remove CONSOLE_ADMIN_TOKEN; not replacing it."
    exit 1
  fi
fi

umask 077
CONSOLE_ADMIN_TOKEN="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(48).toString("base64url"))')"
rm -f "$CONSOLE_TOKEN_FILE"
printf %s "$CONSOLE_ADMIN_TOKEN" > "$CONSOLE_TOKEN_FILE"
if ! printf %s "$CONSOLE_ADMIN_TOKEN" | vercel env add CONSOLE_ADMIN_TOKEN production --project lockscreen-editor-design --sensitive --yes; then
  echo "Failed to add CONSOLE_ADMIN_TOKEN; removing the local token file and stopping."
  rm -f "$CONSOLE_TOKEN_FILE"
  unset CONSOLE_ADMIN_TOKEN
  exit 1
fi
unset CONSOLE_ADMIN_TOKEN
```

The token is kept in `$CONSOLE_TOKEN_FILE` with mode `0600` for the authenticated smoke check, never in the repo or the evidence directory. Delete it after the smoke check. If the file is lost after the variable is created, the value cannot be recovered: remove and replace the variable only with explicit user approval, then rerun the smoke check.

Verify the after state without displaying values:

```bash
vercel env ls --project lockscreen-editor-design --format json > "$EVIDENCE_DIR/env-after.raw.json" 2>&1
env_summary "$EVIDENCE_DIR/env-after.raw.json" > "$EVIDENCE_DIR/env-after.txt"
rm -f "$EVIDENCE_DIR/env-after.raw.json"
grep -E 'CLERK_SECRET_KEY|CONSOLE_ADMIN_TOKEN' "$EVIDENCE_DIR/env-after.txt"
```

Expected: both names appear with Production in their environment lists. `CONSOLE_ADMIN_ROLE` remains absent.

## 4. Migrate Neon Postgres

Pull Production env into a temporary file, snapshot the database, apply migrations, and verify migration state.

```bash
TMP_ENV="$EVIDENCE_DIR/production.env"
umask 077
vercel env pull "$TMP_ENV" --environment production --project lockscreen-editor-design --yes

set -a
. "$TMP_ENV"
set +a

PG_DUMP=/opt/homebrew/opt/postgresql@18/bin/pg_dump
PG_RESTORE=/opt/homebrew/opt/postgresql@18/bin/pg_restore
SNAPSHOT="$EVIDENCE_DIR/before-migration.dump"
if [ -e "$SNAPSHOT" ]; then
  SNAPSHOT="$EVIDENCE_DIR/before-migration-$(date +%Y%m%dT%H%M%S).dump"
fi
SNAPSHOT_TMP="$SNAPSHOT.tmp"
printf %s "$SNAPSHOT" > "$EVIDENCE_DIR/snapshot-path.txt"
"$PG_DUMP" --version
if ! "$PG_DUMP" --format=custom --file="$SNAPSHOT_TMP" "$DATABASE_URL" > "$EVIDENCE_DIR/pgdump.log" 2>&1; then
  echo "pg_dump failed; not migrating. See $EVIDENCE_DIR/pgdump.log"
  rm -f "$SNAPSHOT_TMP" "$TMP_ENV"
  unset DATABASE_URL
  exit 1
fi
mv "$SNAPSHOT_TMP" "$SNAPSHOT"
if ! "$PG_RESTORE" --list "$SNAPSHOT" > "$EVIDENCE_DIR/snapshot-verify.log" 2>&1; then
  echo "Snapshot verification failed; not migrating. See $EVIDENCE_DIR/snapshot-verify.log"
  rm -f "$TMP_ENV"
  unset DATABASE_URL
  exit 1
fi

set -o pipefail
if ! pnpm exec drizzle-kit migrate 2>&1 | tee "$EVIDENCE_DIR/migrate.log"; then
  echo "Migration failed; not querying migration state. See $EVIDENCE_DIR/migrate.log"
  rm -f "$TMP_ENV"
  unset DATABASE_URL
  exit 1
fi

node - <<'NODE' > "$EVIDENCE_DIR/migration-state.json"
const { Client } = require('pg')

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL })
  await client.connect()
  const result = await client.query('select count(*)::int as count from drizzle.__drizzle_migrations')
  process.stdout.write(JSON.stringify(result.rows, null, 2) + '\n')
  await client.end()
}

main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})
NODE

if ! node -e 'const fs=require("fs"); const rows=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); if(!Array.isArray(rows)||!rows[0]||rows[0].count<9) process.exit(1)' "$EVIDENCE_DIR/migration-state.json"; then
  echo "Migration count is below 9; stopping before deploy."
  rm -f "$TMP_ENV"
  unset DATABASE_URL
  exit 1
fi

rm -f "$TMP_ENV"
unset DATABASE_URL
```

Expected: `pgdump.log` is empty, `snapshot-verify.log` is a valid custom-format listing, `pnpm exec drizzle-kit migrate` exits 0, and `migration-state.json` reports a count of at least 9. There are nine migration files from `0000_pale_mercury` through `0008_command_delivery`. A count below 9 stops the sequence before deploy.

If `drizzle-kit migrate` fails with `relation "canvas_state" already exists`, stop before deploy. Compare the existing `canvas_state` and `canvas_assets` columns and primary-key constraints with `0005_canvas_state.sql` and `0006_public_red_shift.sql`. Record a migration as applied only when both its columns and its constraints match; otherwise leave it unrecorded and stop. Before inserting the two rows, confirm every journal entry earlier than `0006` is recorded in `drizzle.__drizzle_migrations` with a matching SHA-256 hash, and stop if any is missing. When all checks match, take the PG18 snapshot, record the two migrations using the SHA-256 hashes of their SQL files and the timestamps from `drizzle/meta/_journal.json`, then rerun migrate. Do not drop or rename existing tables.

If migration still fails, stop before deploy. Restore from the path in `snapshot-path.txt` only with explicit user approval.

## 5. Deploy merged main

This step runs only after the runbook PR merges.

```bash
set -euo pipefail
umask 077
git fetch origin
vercel inspect mural.mudhumeni.africa --json > "$EVIDENCE_DIR/deploy-before.json" 2> "$EVIDENCE_DIR/deploy-before.err"

PREVIOUS_DEPLOYMENT_URL="$(node -e 'const fs=require("fs"); const d=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); if(d.target!=="production"||d.readyState!=="READY"||!d.url) process.exit(1); process.stdout.write(d.url)' "$EVIDENCE_DIR/deploy-before.json")"
printf %s "$PREVIOUS_DEPLOYMENT_URL" > "$EVIDENCE_DIR/previous-deployment-url.txt"

DEPLOY_WORKTREE=/private/var/folders/3x/vty317751d9dtvqpsjpvygzc0000gn/T/opencode/vercel-console-main-deploy
git worktree add "$DEPLOY_WORKTREE" origin/main
cd "$DEPLOY_WORKTREE"
test "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)"
pnpm install --frozen-lockfile
npx tsc --noEmit
npm test
npm run build

TMP_ENV="$EVIDENCE_DIR/production.env"
vercel env pull "$TMP_ENV" --environment production --project lockscreen-editor-design --yes
set -a
. "$TMP_ENV"
set +a

set +e
node - <<'NODE' > "$EVIDENCE_DIR/migration-revision-check.json"
const fs = require('fs')
const crypto = require('node:crypto')
const { Client } = require('pg')

async function main() {
  const journal = JSON.parse(fs.readFileSync('drizzle/meta/_journal.json', 'utf8'))
  const expected = journal.entries.map((entry) => {
    const sql = fs.readFileSync('drizzle/' + entry.tag + '.sql', 'utf8')
    return { tag: entry.tag, hash: crypto.createHash('sha256').update(sql).digest('hex') }
  })
  const client = new Client({ connectionString: process.env.DATABASE_URL })
  await client.connect()
  const result = await client.query('select hash from drizzle.__drizzle_migrations')
  const applied = new Set(result.rows.map((row) => row.hash))
  const missing = expected.filter((entry) => !applied.has(entry.hash))
  process.stdout.write(JSON.stringify({ expected: expected.length, applied: result.rows.length, missing }, null, 2) + '\n')
  await client.end()
  if (missing.length) process.exit(1)
}

main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})
NODE
REVISION_STATUS=$?
set -e
rm -f "$TMP_ENV"
unset DATABASE_URL
if [ "$REVISION_STATUS" -ne 0 ]; then
  echo "Deploy worktree has migrations not recorded in the database; not deploying. Rerun Section 4 from this worktree, then repeat this check."
  exit 1
fi

vercel deploy --project lockscreen-editor-design --prod --yes --logs --json > "$EVIDENCE_DIR/deploy.json" 2> "$EVIDENCE_DIR/deploy-stderr.log"
```

Expected: `deploy-before.json` resolves the production alias to the deployment it currently serves, all checks pass, every migration in the deploy worktree is recorded in the database, the deploy command exits 0, and `deploy.json` contains a `url` for the new production deployment. The block stops before `vercel deploy` if any earlier command or the migration revision check fails.

If the deploy fails or the smoke gate fails, roll back with:

```bash
vercel rollback "$(cat "$EVIDENCE_DIR/previous-deployment-url.txt")" --yes
```

Do not reverse Postgres migrations unless the user explicitly chooses to restore the database.

## 6. Smoke check production

```bash
CONSOLE_TOKEN_FILE="${TMPDIR:-/tmp}/vercel-console-admin-token"
if [ ! -r "$CONSOLE_TOKEN_FILE" ]; then
  echo "Missing $CONSOLE_TOKEN_FILE. A sensitive token cannot be read back from Vercel; rotate it only with explicit user approval, then rerun this check."
  exit 1
fi
CONSOLE_ADMIN_TOKEN="$(cat "$CONSOLE_TOKEN_FILE")"
export CONSOLE_ADMIN_TOKEN

set +e
node - <<'NODE' > "$EVIDENCE_DIR/smoke.json"
const base = 'https://mural.mudhumeni.africa'
const token = process.env.CONSOLE_ADMIN_TOKEN

const checks = [
  {
    name: 'public-time',
    path: '/api/time',
    headers: {},
    redirect: 'follow',
    expect: (res) => res.status === 200 && res.headers.get('cache-control') === 'no-store',
  },
  {
    name: 'console-requires-sign-in',
    path: '/console',
    headers: {},
    redirect: 'manual',
    expect: (res) => res.status >= 300 && res.status < 400 && /sign-in/i.test(res.headers.get('location') || ''),
  },
  {
    name: 'instances-denied',
    path: '/api/instances',
    headers: {},
    redirect: 'follow',
    expect: (res) => res.status === 401,
  },
  {
    name: 'instances-allowed',
    path: '/api/instances',
    headers: token ? { 'x-admin-token': token } : {},
    redirect: 'follow',
    expect: (res) => res.status === 200,
  },
]

async function main() {
  const results = []
  for (const check of checks) {
    const res = await fetch(base + check.path, { headers: check.headers, redirect: check.redirect, cache: 'no-store' })
    results.push({ name: check.name, status: res.status, pass: check.expect(res) })
  }
  process.stdout.write(JSON.stringify(results, null, 2) + '\n')
  if (results.some((result) => !result.pass)) process.exit(1)
}

main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})
NODE
SMOKE_STATUS=$?

rm -f "$CONSOLE_TOKEN_FILE"
unset CONSOLE_ADMIN_TOKEN
exit "$SMOKE_STATUS"
```

Expected: `smoke.json` contains four entries and every `pass` value is `true`. The block exits with the Node command's status, so a failed smoke check stays visible after cleanup. Do not add response bodies to evidence because instance data may be sensitive.

## 7. Record the result

Keep these evidence files:

- `env-before.txt`, `env-after.txt`
- `pgdump.log`, `snapshot-verify.log`, `snapshot-path.txt`, `migrate.log`, `migration-state.json`
- `deploy-before.json`, `deploy-before.err`, `deploy.json`, `deploy-stderr.log`, `previous-deployment-url.txt`, `migration-revision-check.json`
- `smoke.json`

Report the production alias, the new deployment URL, the PR URL, and the evidence directory. Do not report any secret value.
````

- [ ] **Step 2: Verify the runbook contains the required commands**

Run:

```bash
grep -nE 'clerk env pull --instance prod --file|vercel env add CLERK_SECRET_KEY|vercel env add CONSOLE_ADMIN_TOKEN|pnpm exec drizzle-kit migrate|vercel deploy --project lockscreen-editor-design --prod|vercel rollback|/api/time|/console|/api/instances' docs/vercel-console-deployment.md
```

Expected output includes every pattern. No line contains a secret value.

- [ ] **Step 3: Check the diff for whitespace errors**

Run: `git diff --check`

Expected: no output.

- [ ] **Step 4: Commit the runbook**

Run:

```bash
git add docs/vercel-console-deployment.md
git commit -m "docs: add Vercel console deployment runbook"
```

Expected: one file is committed and git status is clean.

---

### Task 2: Verify prerequisites and capture the before state

**Files:**
- Evidence: `vercel-console-deploy-evidence/env-before.txt`
- Evidence: `vercel-console-deploy-evidence/deploy-before.txt`

- [ ] **Step 1: Verify worktree and auth health**

Run:

```bash
git status --porcelain
git branch --show-current
clerk doctor --json > /private/var/folders/3x/vty317751d9dtvqpsjpvygzc0000gn/T/opencode/vercel-console-deploy-evidence/clerk-doctor.json 2>&1
greptile whoami
vercel whoami
```

Expected: git status is empty, branch is `deploy/vercel-console-1130a`, Clerk auth is valid, Greptile reports signed in, and Vercel reports `itariro`.

If Clerk auth is invalid, ask the user to run `clerk auth login` and configure the production instance. If Greptile is not signed in, ask the user to run `greptile login`. Stop until both pass.

- [ ] **Step 2: Capture Vercel before state**

Run:

```bash
EVIDENCE_DIR=/private/var/folders/3x/vty317751d9dtvqpsjpvygzc0000gn/T/opencode/vercel-console-deploy-evidence
mkdir -p "$EVIDENCE_DIR"
umask 077
env_summary() {
  node -e 'const fs=require("fs"); const t=fs.readFileSync(process.argv[1],"utf8"); const d=JSON.parse(t.slice(t.search(/[\[{]/))); const rows=d.envs||[]; process.stdout.write(JSON.stringify(rows.map((r)=>({key:r.key,type:r.type,target:r.target})),null,2)+"\n")' "$1"
}
vercel env ls --project lockscreen-editor-design --format json > "$EVIDENCE_DIR/env-before.raw.json" 2>&1
env_summary "$EVIDENCE_DIR/env-before.raw.json" > "$EVIDENCE_DIR/env-before.txt"
rm -f "$EVIDENCE_DIR/env-before.raw.json"
vercel inspect lockscreen-editor-design-r5pub780j-itariros-projects.vercel.app > "$EVIDENCE_DIR/deploy-before.txt" 2>&1
```

Expected: `env-before.txt` lists existing production variables and records whether `CLERK_SECRET_KEY` and `CONSOLE_ADMIN_TOKEN` are present. `deploy-before.txt` shows the current production deployment. Do not overwrite or silently reuse an existing value.

---

### Task 3: Add the two Production env vars

**Files:**
- Evidence: `vercel-console-deploy-evidence/env-after.txt`

- [ ] **Step 1: Add secrets through stdin**

Run this whole block once. Do not run any command that echoes a secret value.

```bash
has_env() {
  grep -q "\"key\": \"$1\"" "$EVIDENCE_DIR/env-before.txt"
}

CLERK_ENV_FILE="$EVIDENCE_DIR/clerk-production.env"
if has_env CLERK_SECRET_KEY; then
  echo "CLERK_SECRET_KEY already exists in Vercel. Not overwriting."
  echo "Pull the Clerk production value only as the source of truth; do not claim it matches Vercel."
else
  clerk env pull --instance prod --file "$CLERK_ENV_FILE"
  CLERK_SECRET_KEY="$(awk -F= '$1 == "CLERK_SECRET_KEY" { sub(/^[^=]*=/, ""); print; exit }' "$CLERK_ENV_FILE")"
  rm -f "$CLERK_ENV_FILE"
  if [ -z "$CLERK_SECRET_KEY" ]; then
    echo "CLERK_SECRET_KEY missing from Clerk production keys"
    exit 1
  fi
  if ! printf %s "$CLERK_SECRET_KEY" | vercel env add CLERK_SECRET_KEY production --project lockscreen-editor-design --sensitive --yes; then
    echo "Failed to add CLERK_SECRET_KEY; stopping."
    unset CLERK_SECRET_KEY
    exit 1
  fi
  unset CLERK_SECRET_KEY
fi

CONSOLE_TOKEN_FILE="${TMPDIR:-/tmp}/vercel-console-admin-token"
if has_env CONSOLE_ADMIN_TOKEN; then
  if [ "${CONSOLE_ADMIN_TOKEN_ROTATE:-0}" != "1" ]; then
    echo "CONSOLE_ADMIN_TOKEN already exists and sensitive values cannot be read back."
    echo "Set CONSOLE_ADMIN_TOKEN_ROTATE=1 only with explicit user approval to remove and replace it."
    exit 1
  fi
  if ! vercel env rm CONSOLE_ADMIN_TOKEN production --project lockscreen-editor-design --yes; then
    echo "Failed to remove CONSOLE_ADMIN_TOKEN; not replacing it."
    exit 1
  fi
fi

umask 077
CONSOLE_ADMIN_TOKEN="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(48).toString("base64url"))')"
rm -f "$CONSOLE_TOKEN_FILE"
printf %s "$CONSOLE_ADMIN_TOKEN" > "$CONSOLE_TOKEN_FILE"
if ! printf %s "$CONSOLE_ADMIN_TOKEN" | vercel env add CONSOLE_ADMIN_TOKEN production --project lockscreen-editor-design --sensitive --yes; then
  echo "Failed to add CONSOLE_ADMIN_TOKEN; removing the local token file and stopping."
  rm -f "$CONSOLE_TOKEN_FILE"
  unset CONSOLE_ADMIN_TOKEN
  exit 1
fi
unset CONSOLE_ADMIN_TOKEN
```

Expected: a missing variable is added, and an existing one is not overwritten. `CONSOLE_ADMIN_TOKEN` is kept in `$CONSOLE_TOKEN_FILE` with mode `0600` for the authenticated smoke check. Rotate an existing token only with explicit user approval.

- [ ] **Step 2: Verify the after state**

Run:

```bash
EVIDENCE_DIR=/private/var/folders/3x/vty317751d9dtvqpsjpvygzc0000gn/T/opencode/vercel-console-deploy-evidence
env_summary() {
  node -e 'const fs=require("fs"); const t=fs.readFileSync(process.argv[1],"utf8"); const d=JSON.parse(t.slice(t.search(/[\[{]/))); const rows=d.envs||[]; process.stdout.write(JSON.stringify(rows.map((r)=>({key:r.key,type:r.type,target:r.target})),null,2)+"\n")' "$1"
}
vercel env ls --project lockscreen-editor-design --format json > "$EVIDENCE_DIR/env-after.raw.json" 2>&1
env_summary "$EVIDENCE_DIR/env-after.raw.json" > "$EVIDENCE_DIR/env-after.txt"
rm -f "$EVIDENCE_DIR/env-after.raw.json"
grep -E 'CLERK_SECRET_KEY|CONSOLE_ADMIN_TOKEN' "$EVIDENCE_DIR/env-after.txt"
```

Expected: both names appear with Production in their environment lists. `CONSOLE_ADMIN_ROLE` is still absent.

---

### Task 4: Snapshot and migrate Neon Postgres

**Files:**
- Evidence: `vercel-console-deploy-evidence/before-migration.dump`
- Evidence: `vercel-console-deploy-evidence/snapshot-path.txt`
- Evidence: `vercel-console-deploy-evidence/pgdump.log`
- Evidence: `vercel-console-deploy-evidence/snapshot-verify.log`
- Evidence: `vercel-console-deploy-evidence/migrate.log`
- Evidence: `vercel-console-deploy-evidence/migration-state.json`

- [ ] **Step 1: Run the migration block**

Run:

```bash
EVIDENCE_DIR=/private/var/folders/3x/vty317751d9dtvqpsjpvygzc0000gn/T/opencode/vercel-console-deploy-evidence
TMP_ENV="$EVIDENCE_DIR/production.env"
umask 077
vercel env pull "$TMP_ENV" --environment production --project lockscreen-editor-design --yes

set -a
. "$TMP_ENV"
set +a

PG_DUMP=/opt/homebrew/opt/postgresql@18/bin/pg_dump
PG_RESTORE=/opt/homebrew/opt/postgresql@18/bin/pg_restore
SNAPSHOT="$EVIDENCE_DIR/before-migration.dump"
if [ -e "$SNAPSHOT" ]; then
  SNAPSHOT="$EVIDENCE_DIR/before-migration-$(date +%Y%m%dT%H%M%S).dump"
fi
SNAPSHOT_TMP="$SNAPSHOT.tmp"
printf %s "$SNAPSHOT" > "$EVIDENCE_DIR/snapshot-path.txt"
"$PG_DUMP" --version
if ! "$PG_DUMP" --format=custom --file="$SNAPSHOT_TMP" "$DATABASE_URL" > "$EVIDENCE_DIR/pgdump.log" 2>&1; then
  echo "pg_dump failed; not migrating. See $EVIDENCE_DIR/pgdump.log"
  rm -f "$SNAPSHOT_TMP" "$TMP_ENV"
  unset DATABASE_URL
  exit 1
fi
mv "$SNAPSHOT_TMP" "$SNAPSHOT"
if ! "$PG_RESTORE" --list "$SNAPSHOT" > "$EVIDENCE_DIR/snapshot-verify.log" 2>&1; then
  echo "Snapshot verification failed; not migrating. See $EVIDENCE_DIR/snapshot-verify.log"
  rm -f "$TMP_ENV"
  unset DATABASE_URL
  exit 1
fi

set -o pipefail
if ! pnpm exec drizzle-kit migrate 2>&1 | tee "$EVIDENCE_DIR/migrate.log"; then
  echo "Migration failed; not querying migration state. See $EVIDENCE_DIR/migrate.log"
  rm -f "$TMP_ENV"
  unset DATABASE_URL
  exit 1
fi

node - <<'NODE' > "$EVIDENCE_DIR/migration-state.json"
const { Client } = require('pg')

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL })
  await client.connect()
  const result = await client.query('select count(*)::int as count from drizzle.__drizzle_migrations')
  process.stdout.write(JSON.stringify(result.rows, null, 2) + '\n')
  await client.end()
}

main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})
NODE

if ! node -e 'const fs=require("fs"); const rows=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); if(!Array.isArray(rows)||!rows[0]||rows[0].count<9) process.exit(1)' "$EVIDENCE_DIR/migration-state.json"; then
  echo "Migration count is below 9; stopping before deploy."
  rm -f "$TMP_ENV"
  unset DATABASE_URL
  exit 1
fi

rm -f "$TMP_ENV"
unset DATABASE_URL
```

Expected: `pgdump.log` is empty, `snapshot-verify.log` is a valid custom-format listing, `pnpm exec drizzle-kit migrate` exits 0, and `migration-state.json` reports a count of at least 9. A failed dump or migration, or a count below 9, stops the block before later steps.

- [ ] **Step 2: Stop on migration failure**

If the migration command exits non-zero, do not continue. Ask the user before restoring from the path in `snapshot-path.txt`. If migration fails with `relation "canvas_state" already exists`, compare the existing `canvas_state` and `canvas_assets` columns and primary-key constraints with `0005_canvas_state.sql` and `0006_public_red_shift.sql`. Record a migration as applied only when both its columns and its constraints match; otherwise leave it unrecorded and stop. Before inserting those rows, confirm every journal entry earlier than `0006` is recorded with a matching SHA-256 hash, and stop if any is missing.

---

### Task 5: Push, review, and merge the runbook PR

**Files:**
- Commit from Task 1: `docs/vercel-console-deployment.md`

- [ ] **Step 1: Run repo checks**

Run:

```bash
npx tsc --noEmit
npm test
npm run build
git diff --check
```

Expected: all commands exit 0. `npm test` reports 1321 passed and 7 skipped unless `origin/main` moved during this task.

- [ ] **Step 2: Push the task branch**

Run:

```bash
git push -u origin deploy/vercel-console-1130a
```

Expected: the branch pushes without force.

- [ ] **Step 3: Open the PR**

Run:

```bash
gh pr create --base main --head deploy/vercel-console-1130a --title "docs: document Vercel console deployment" --body "Adds a runbook for the lockscreen-editor-design production deployment. It covers Clerk and Vercel env prerequisites, Production-only secret handling, explicit Neon Postgres migration, deployment from merged main, smoke checks, evidence, and rollback. No app code changes."
```

Expected: `gh` prints the PR URL. Save it in the final report.

- [ ] **Step 4: Run the Greptile loop**

Run `/greploop` until Greptile reports 5/5 with zero unresolved comments. If the CLI reports that it is not signed in, ask the user to run `greptile login` and stop until it passes.

- [ ] **Step 5: Merge the PR**

Run:

```bash
PR_NUMBER="$(gh pr view --json number --jq .number)"
gh pr merge "$PR_NUMBER" --squash
gh pr view "$PR_NUMBER" --json state --jq .state
```

Expected: final state is `MERGED`. Do not deploy before this passes.

---

### Task 6: Deploy merged main to production

**Files:**
- Evidence: `vercel-console-deploy-evidence/deploy-before.json`
- Evidence: `vercel-console-deploy-evidence/deploy-before.err`
- Evidence: `vercel-console-deploy-evidence/previous-deployment-url.txt`
- Evidence: `vercel-console-deploy-evidence/migration-revision-check.json`
- Evidence: `vercel-console-deploy-evidence/deploy.json`
- Evidence: `vercel-console-deploy-evidence/deploy-stderr.log`

- [ ] **Step 1: Capture the previous production deployment**

Run:

```bash
EVIDENCE_DIR=/private/var/folders/3x/vty317751d9dtvqpsjpvygzc0000gn/T/opencode/vercel-console-deploy-evidence
git fetch origin
vercel inspect mural.mudhumeni.africa --json > "$EVIDENCE_DIR/deploy-before.json" 2> "$EVIDENCE_DIR/deploy-before.err"

PREVIOUS_DEPLOYMENT_URL="$(node -e 'const fs=require("fs"); const d=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); if(d.target!=="production"||d.readyState!=="READY"||!d.url) process.exit(1); process.stdout.write(d.url)' "$EVIDENCE_DIR/deploy-before.json")"
printf %s "$PREVIOUS_DEPLOYMENT_URL" > "$EVIDENCE_DIR/previous-deployment-url.txt"
```

Expected: `previous-deployment-url.txt` contains the deployment currently served by the production alias, and no other text.

- [ ] **Step 2: Create a clean deploy worktree**

Run:

```bash
set -euo pipefail
DEPLOY_WORKTREE=/private/var/folders/3x/vty317751d9dtvqpsjpvygzc0000gn/T/opencode/vercel-console-main-deploy
git worktree add "$DEPLOY_WORKTREE" origin/main
cd "$DEPLOY_WORKTREE"
test "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)"
pnpm install --frozen-lockfile
npx tsc --noEmit
npm test
npm run build
```

Expected: all checks exit 0 and the worktree HEAD equals `origin/main`.

If the worktree path already exists, stop and inspect it instead of overwriting it.

- [ ] **Step 3: Verify the deploy worktree's migration set**

Run from the clean deploy worktree:

```bash
EVIDENCE_DIR=/private/var/folders/3x/vty317751d9dtvqpsjpvygzc0000gn/T/opencode/vercel-console-deploy-evidence
TMP_ENV="$EVIDENCE_DIR/production.env"
umask 077
vercel env pull "$TMP_ENV" --environment production --project lockscreen-editor-design --yes
set -a
. "$TMP_ENV"
set +a

set +e
node - <<'NODE' > "$EVIDENCE_DIR/migration-revision-check.json"
const fs = require('fs')
const crypto = require('node:crypto')
const { Client } = require('pg')

async function main() {
  const journal = JSON.parse(fs.readFileSync('drizzle/meta/_journal.json', 'utf8'))
  const expected = journal.entries.map((entry) => {
    const sql = fs.readFileSync('drizzle/' + entry.tag + '.sql', 'utf8')
    return { tag: entry.tag, hash: crypto.createHash('sha256').update(sql).digest('hex') }
  })
  const client = new Client({ connectionString: process.env.DATABASE_URL })
  await client.connect()
  const result = await client.query('select hash from drizzle.__drizzle_migrations')
  const applied = new Set(result.rows.map((row) => row.hash))
  const missing = expected.filter((entry) => !applied.has(entry.hash))
  process.stdout.write(JSON.stringify({ expected: expected.length, applied: result.rows.length, missing }, null, 2) + '\n')
  await client.end()
  if (missing.length) process.exit(1)
}

main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})
NODE
REVISION_STATUS=$?
set -e
rm -f "$TMP_ENV"
unset DATABASE_URL
if [ "$REVISION_STATUS" -ne 0 ]; then
  echo "Deploy worktree has migrations not recorded in the database; not deploying. Rerun Task 4 from this worktree, then repeat this check."
  exit 1
fi
```

Expected: `migration-revision-check.json` reports no missing entries.

- [ ] **Step 4: Deploy**

Run from the clean deploy worktree:

```bash
vercel deploy --project lockscreen-editor-design --prod --yes --logs --json > /private/var/folders/3x/vty317751d9dtvqpsjpvygzc0000gn/T/opencode/vercel-console-deploy-evidence/deploy.json 2> /private/var/folders/3x/vty317751d9dtvqpsjpvygzc0000gn/T/opencode/vercel-console-deploy-evidence/deploy-stderr.log
```

Expected: the command exits 0 and `deploy.json` contains a `url` field for the new production deployment.

---

### Task 7: Run the production smoke gate

**Files:**
- Evidence: `vercel-console-deploy-evidence/smoke.json`

- [ ] **Step 1: Run the smoke checks**

Run:

```bash
EVIDENCE_DIR=/private/var/folders/3x/vty317751d9dtvqpsjpvygzc0000gn/T/opencode/vercel-console-deploy-evidence
CONSOLE_TOKEN_FILE="${TMPDIR:-/tmp}/vercel-console-admin-token"
if [ ! -r "$CONSOLE_TOKEN_FILE" ]; then
  echo "Missing $CONSOLE_TOKEN_FILE. A sensitive token cannot be read back from Vercel; rotate it only with explicit user approval, then rerun this check."
  exit 1
fi
CONSOLE_ADMIN_TOKEN="$(cat "$CONSOLE_TOKEN_FILE")"
export CONSOLE_ADMIN_TOKEN

set +e
node - <<'NODE' > "$EVIDENCE_DIR/smoke.json"
const base = 'https://mural.mudhumeni.africa'
const token = process.env.CONSOLE_ADMIN_TOKEN

const checks = [
  {
    name: 'public-time',
    path: '/api/time',
    headers: {},
    redirect: 'follow',
    expect: (res) => res.status === 200 && res.headers.get('cache-control') === 'no-store',
  },
  {
    name: 'console-requires-sign-in',
    path: '/console',
    headers: {},
    redirect: 'manual',
    expect: (res) => res.status >= 300 && res.status < 400 && /sign-in/i.test(res.headers.get('location') || ''),
  },
  {
    name: 'instances-denied',
    path: '/api/instances',
    headers: {},
    redirect: 'follow',
    expect: (res) => res.status === 401,
  },
  {
    name: 'instances-allowed',
    path: '/api/instances',
    headers: token ? { 'x-admin-token': token } : {},
    redirect: 'follow',
    expect: (res) => res.status === 200,
  },
]

async function main() {
  const results = []
  for (const check of checks) {
    const res = await fetch(base + check.path, { headers: check.headers, redirect: check.redirect, cache: 'no-store' })
    results.push({ name: check.name, status: res.status, pass: check.expect(res) })
  }
  process.stdout.write(JSON.stringify(results, null, 2) + '\n')
  if (results.some((result) => !result.pass)) process.exit(1)
}

main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})
NODE
SMOKE_STATUS=$?

rm -f "$CONSOLE_TOKEN_FILE"
unset CONSOLE_ADMIN_TOKEN
exit "$SMOKE_STATUS"
```

Expected: the block exits with the Node command's status and `smoke.json` contains four entries with `pass: true`.

- [ ] **Step 2: Roll back if the smoke gate fails**

Run:

```bash
vercel rollback "$(cat /private/var/folders/3x/vty317751d9dtvqpsjpvygzc0000gn/T/opencode/vercel-console-deploy-evidence/previous-deployment-url.txt)" --yes
```

Expected: Vercel reports that the previous deployment is now current. Do not reverse Postgres migrations unless the user explicitly asks.

---

### Task 8: Report completion

- [ ] **Step 1: Collect final evidence paths**

Run:

```bash
ls -l /private/var/folders/3x/vty317751d9dtvqpsjpvygzc0000gn/T/opencode/vercel-console-deploy-evidence
```

Expected: all evidence files from the runbook are present.

- [ ] **Step 2: Report to the user**

Include the PR URL, production alias, new deployment URL, migration count, smoke result, and evidence directory. Do not include any secret value.
