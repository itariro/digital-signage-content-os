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
