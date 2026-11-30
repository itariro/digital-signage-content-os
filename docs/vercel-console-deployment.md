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

Confirm `CLERK_SECRET_KEY` and `CONSOLE_ADMIN_TOKEN` are absent from `env-before.txt` and that every existing variable is listed for its current targets.

## 3. Add Production env vars

Use stdin so no secret appears in command history, logs, or chat. Do not use `--force`. If either add command fails because the variable exists, stop and report it.

```bash
CLERK_ENV_FILE="$EVIDENCE_DIR/clerk-production.env"
clerk env pull --instance prod --file "$CLERK_ENV_FILE"
CLERK_SECRET_KEY="$(awk -F= '$1 == "CLERK_SECRET_KEY" { sub(/^[^=]*=/, ""); print; exit }' "$CLERK_ENV_FILE")"
rm -f "$CLERK_ENV_FILE"
if [ -z "$CLERK_SECRET_KEY" ]; then
  echo "CLERK_SECRET_KEY missing from Clerk production keys"
  exit 1
fi
printf %s "$CLERK_SECRET_KEY" | vercel env add CLERK_SECRET_KEY production --project lockscreen-editor-design --sensitive --yes
unset CLERK_SECRET_KEY

CONSOLE_ADMIN_TOKEN="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(48).toString("base64url"))')"
printf %s "$CONSOLE_ADMIN_TOKEN" | vercel env add CONSOLE_ADMIN_TOKEN production --project lockscreen-editor-design --sensitive --yes
unset CONSOLE_ADMIN_TOKEN
```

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
vercel env pull "$TMP_ENV" --environment production --project lockscreen-editor-design --yes

set -a
. "$TMP_ENV"
set +a

PG_DUMP=/opt/homebrew/opt/postgresql@18/bin/pg_dump
"$PG_DUMP" --version
"$PG_DUMP" --format=custom --file="$EVIDENCE_DIR/before-migration.dump" "$DATABASE_URL" > "$EVIDENCE_DIR/pgdump.log" 2>&1
pnpm exec drizzle-kit migrate 2>&1 | tee "$EVIDENCE_DIR/migrate.log"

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

rm -f "$TMP_ENV"
unset DATABASE_URL
```

Expected: `pg_dump.log` is empty, `pnpm exec drizzle-kit migrate` exits 0, and `migration-state.json` reports a count of at least 9. There are nine migration files from `0000_pale_mercury` through `0008_command_delivery`.

If `drizzle-kit migrate` fails with `relation "canvas_state" already exists`, stop before deploy. Compare the existing `canvas_state` and `canvas_assets` columns with `0005_canvas_state.sql` and `0006_public_red_shift.sql`. If they match, take the PG18 snapshot, record those two migrations in `drizzle.__drizzle_migrations` using the SHA-256 hashes of their SQL files and the timestamps from `drizzle/meta/_journal.json`, then rerun migrate. Do not drop or rename existing tables.

If migration still fails, stop before deploy. Restore from `before-migration.dump` only with explicit user approval.

## 5. Deploy merged main

This step runs only after the runbook PR merges.

```bash
git fetch origin
vercel ls lockscreen-editor-design --environment production --format json > "$EVIDENCE_DIR/deploy-before.json" 2>&1

PREVIOUS_DEPLOYMENT_URL="$(node -e 'const fs=require("fs"); const d=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); const rows=(d.deployments||[]).filter((r)=>r.target==="production"&&r.state==="READY"); if(!rows.length) process.exit(1); process.stdout.write(rows[0].url)' "$EVIDENCE_DIR/deploy-before.json")"
printf %s "$PREVIOUS_DEPLOYMENT_URL" > "$EVIDENCE_DIR/previous-deployment-url.txt"

DEPLOY_WORKTREE=/private/var/folders/3x/vty317751d9dtvqpsjpvygzc0000gn/T/opencode/vercel-console-main-deploy
git worktree add "$DEPLOY_WORKTREE" origin/main
cd "$DEPLOY_WORKTREE"
pnpm install --frozen-lockfile
npx tsc --noEmit
npm test
npm run build

vercel deploy --project lockscreen-editor-design --prod --yes --logs --json > "$EVIDENCE_DIR/deploy.json" 2> "$EVIDENCE_DIR/deploy-stderr.log"
```

Expected: checks pass, the deploy command exits 0, and `deploy.json` contains a `url` for the new production deployment.

If the deploy fails or the smoke gate fails, roll back with:

```bash
vercel rollback "$(cat "$EVIDENCE_DIR/previous-deployment-url.txt")" --yes
```

Do not reverse Postgres migrations unless the user explicitly chooses to restore the database.

## 6. Smoke check production

```bash
TMP_ENV="$EVIDENCE_DIR/production.env"
vercel env pull "$TMP_ENV" --environment production --project lockscreen-editor-design --yes

set -a
. "$TMP_ENV"
set +a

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

rm -f "$TMP_ENV"
unset CONSOLE_ADMIN_TOKEN
```

Expected: `smoke.json` contains four entries and every `pass` value is `true`. The command exits 0. Do not add response bodies to evidence because instance data may be sensitive.

## 7. Record the result

Keep these evidence files:

- `env-before.txt`, `env-after.txt`
- `pgdump.log`, `migrate.log`, `migration-state.json`
- `deploy-before.json`, `deploy.json`, `deploy-stderr.log`, `previous-deployment-url.txt`
- `smoke.json`

Report the production alias, the new deployment URL, the PR URL, and the evidence directory. Do not report any secret value.
