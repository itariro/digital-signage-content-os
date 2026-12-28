#!/usr/bin/env bash
# Static regression checks for installer hardening: legacy display stack
# removal (D1), session X liveness (D2), standalone runtime (D3), package
# cache cleanup (D10) and existing app source replacement (D11).
set -Eeuo pipefail
REPO=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
fail=0
ok() { echo "PASS: $*"; }
bad() { echo "FAIL: $*"; fail=1; }
SCRIPT="$REPO/install-kiosk.sh"

bash -n "$SCRIPT" || bad "install-kiosk.sh has a syntax error"

# D1: legacy lightdm/chromium stack is stopped, purged and its kiosk configs removed.
PURGE=$(sed -n '/^t_purge_legacy()/,/^}/p' "$SCRIPT")
[[ -n $PURGE ]] || bad "t_purge_legacy function missing"
for needle in 'systemctl stop lightdm' 'systemctl disable lightdm' 'apt-get purge' 'lightdm' 'chromium' \
    '/etc/lightdm/lightdm.conf.d/50-kiosk.conf' '/etc/chromium/policies/managed/kiosk.json'; do
  printf '%s\n' "$PURGE" | grep -Fq "$needle" || bad "t_purge_legacy missing: $needle"
done
GETTY=$(sed -n '/^t_getty()/,/^}/p' "$SCRIPT")
printf '%s\n' "$GETTY" | grep -Fq 't_purge_legacy' || bad "t_getty does not purge the legacy display stack"
BOOT=$(sed -n '/^t_enable_boot()/,/^}/p' "$SCRIPT")
printf '%s\n' "$BOOT" | grep -Fq 'set-default multi-user.target' || bad "t_enable_boot does not boot to multi-user.target"
printf '%s\n' "$BOOT" | grep -Fq 'getty@tty1' || bad "t_enable_boot does not enable getty@tty1"
if printf '%s\n' "$BOOT" | grep -Fq 'enable lightdm'; then bad "t_enable_boot still enables lightdm"; fi

# D2: the session probes the X display and exits when Xorg dies so kiosk-xinit restarts it.
SESSION=$(sed -n '/^t_write_session()/,/^SESSION_EOF$/p' "$SCRIPT")
printf '%s\n' "$SESSION" | grep -Fq 'xset q' || bad "session.sh does not probe X with xset q"
printf '%s\n' "$SESSION" | grep -Fq 'x_alive()' || bad "session.sh has no x_alive helper"
printf '%s\n' "$SESSION" | grep -Fq 'X display' || bad "session.sh does not log a lost X display"
printf '%s\n' "$SESSION" | grep -Eq 'if ! x_alive; then' || bad "session.sh does not check X liveness before/while running"
# Both the pre-launch path and the supervision loop must exit the session.
[[ $(printf '%s\n' "$SESSION" | grep -Fc 'if ! x_alive; then') -ge 2 ]] || bad "session.sh needs X liveness checks before launch and in supervision loop"

# D3: service runs the prepared standalone server; build prepares the standalone tree.
SERVICE=$(sed -n '/^t_write_app_service()/,/^}/p' "$SCRIPT")
printf '%s\n' "$SERVICE" | grep -Fq '.next/standalone/server.js' || bad "dscos.service does not run the standalone server"
printf '%s\n' "$SERVICE" | grep -Fq '/usr/bin/node' || bad "dscos.service does not use /usr/bin/node"
if printf '%s\n' "$SERVICE" | grep -Fq 'npm run start'; then bad "dscos.service still runs npm start"; fi
printf '%s\n' "$SERVICE" | grep -Fq 'HOSTNAME=127.0.0.1' || bad "dscos.service does not bind 127.0.0.1"
PREP=$(sed -n '/^t_prepare_standalone()/,/^}/p' "$SCRIPT")
[[ -n $PREP ]] || bad "t_prepare_standalone function missing"
# Standalone preparation rules live in lib/kiosk/standalone.ts; the installer
# delegates instead of duplicating copy/symlink logic.
printf '%s\n' "$PREP" | grep -Fq 'lib/kiosk/standalone.ts' || bad "t_prepare_standalone does not call the shared standalone service"
printf '%s\n' "$PREP" | grep -Fq 'prepareStandalone' || bad "t_prepare_standalone does not use prepareStandalone"
printf '%s\n' "$PREP" | grep -Fq 'linkRuntimeNodeModules' || bad "t_prepare_standalone does not use linkRuntimeNodeModules"
if printf '%s\n' "$PREP" | grep -Eq 'cp -a|cp -aL|ln -s \.next/standalone|mkdir -p "\$\{standalone'; then
  bad "t_prepare_standalone still reimplements standalone preparation"
fi
BUILD=$(sed -n '/^t_build_app()/,/^}/p' "$SCRIPT")
printf '%s\n' "$BUILD" | grep -Fq 't_prepare_standalone' || bad "t_build_app does not prepare the standalone runtime"

# D10: installer clears apt lists, npm and pnpm caches through the shared
# cleanPackageCaches service instead of a hand-maintained path list.
CLEAN=$(sed -n '/^t_apt_clean()/,/^}/p' "$SCRIPT")
printf '%s\n' "$CLEAN" | grep -Fq 'lib/kiosk/standalone.ts' || bad "t_apt_clean does not call the shared cache cleanup service"
printf '%s\n' "$CLEAN" | grep -Fq 'cleanPackageCaches' || bad "t_apt_clean does not use cleanPackageCaches"
if printf '%s\n' "$CLEAN" | grep -Fq '/var/lib/apt/lists'; then
  bad "t_apt_clean still hardcodes cache paths"
fi
STAGE=$(sed -n '/^stage_app_source()/,/^}/p' "$SCRIPT")
printf '%s\n' "$STAGE" | grep -Fq 'lib/storage/runtime-manifest.ts' || bad "stage_app_source does not read the shared exclusion manifest"
printf '%s\n' "$STAGE" | grep -Fq 'deployExclusions' || bad "stage_app_source does not use deployExclusions"
if printf '%s\n' "$STAGE" | grep -Fq -- '--exclude=docs'; then
  bad "stage_app_source still hardcodes development exclusions"
fi

# D11: stale/legacy app dirs are backed up and a different checkout replaces the app source.
DEPLOY=$(sed -n '/^t_deploy_app()/,/^}/p' "$SCRIPT")
printf '%s\n' "$DEPLOY" | grep -Fq 'is_dscos_source' || bad "t_deploy_app does not validate the existing app source"
printf '%s\n' "$DEPLOY" | grep -Fq '.legacy-' || bad "t_deploy_app does not back up legacy directories"
printf '%s\n' "$DEPLOY" | grep -Fq '.stage.' || bad "t_deploy_app does not stage replacement source"
if printf '%s\n' "$DEPLOY" | grep -Fq 'rm -rf "$old"'; then bad "t_deploy_app deletes the previous runtime before the build validates the replacement"; fi
printf '%s\n' "$DEPLOY" | grep -Fq 'restore_previous_app' || bad "t_deploy_app does not restore the previous app when install fails"
# Device data configured inside the app tree must survive a source swap.
CONFIGURED_DATA=$(sed -n '/^configured_data_dir()/,/^}/p' "$SCRIPT")
printf '%s\n' "$CONFIGURED_DATA" | grep -Fq 'FRAME_DATA_DIR' || bad "configured_data_dir does not read FRAME_DATA_DIR"
PRESERVE=$(sed -n '/^preserve_device_data()/,/^}/p' "$SCRIPT")
[[ -n $PRESERVE ]] || bad "preserve_device_data function missing"
printf '%s\n' "$PRESERVE" | grep -Fq 'cp -a' || bad "preserve_device_data does not copy device data"
ACTIVATE=$(sed -n '/^activate_staged_app()/,/^}/p' "$SCRIPT")
printf '%s\n' "$ACTIVATE" | grep -Fq 'preserve_device_data' || bad "activate_staged_app does not preserve device data"
if printf '%s\n' "$ACTIVATE" | grep -Fq 'rm -rf "$old"'; then bad "activate_staged_app deletes the previous runtime"; fi
COMMIT=$(sed -n '/^commit_previous_app()/,/^}/p' "$SCRIPT")
printf '%s\n' "$COMMIT" | grep -Fq 'rm -rf' || bad "commit_previous_app does not remove the previous runtime after validation"
printf '%s\n' "$DEPLOY" | grep -Fq '! -L "$app_dir/node_modules"' || bad "t_deploy_app restores .old from a partial build without checking the prepared node_modules link"
BUILD=$(sed -n '/^t_build_app()/,/^}/p' "$SCRIPT")
printf '%s\n' "$BUILD" | grep -Fq 'restore_previous_app' || bad "t_build_app does not restore the previous runtime on failure"
printf '%s\n' "$BUILD" | grep -Fq 'commit_previous_app' || bad "t_build_app does not commit the replacement after validation"

# The compiled CLI resolves @/ aliases by bundling with esbuild and bundles
# zod so standalone node_modules does not need a top-level zod package. The
# bundling rules live in lib/release/cli-bundle.ts; the installer delegates.
CLI_BUILD=$(sed -n '/^build_kiosk_cli()/,/^}/p' "$SCRIPT")
printf '%s\n' "$CLI_BUILD" | grep -Fq 'lib/release/cli-bundle.ts' || bad "build_kiosk_cli does not call the shared CLI bundle service"
printf '%s\n' "$CLI_BUILD" | grep -Fq 'bundleCli' || bad "build_kiosk_cli does not use bundleCli"
if printf '%s\n' "$CLI_BUILD" | grep -Fq -- '--external:'; then
  bad "build_kiosk_cli still duplicates the bundle externals"
fi
BUNDLE=$(cat "$REPO/lib/release/cli-bundle.ts")
printf '%s\n' "$BUNDLE" | grep -Fq -- "'--bundle'" || bad "bundleCli does not bundle the CLI"
printf '%s\n' "$BUNDLE" | grep -Fq -- '--alias:@=' || bad "bundleCli does not resolve @/ aliases"
if printf '%s\n' "$BUNDLE" | grep -Fq -- '--packages=external'; then
  bad "bundleCli still externalizes every package, including zod"
fi
printf '%s\n' "$BUNDLE" | grep -Fq -- '--external:better-sqlite3' || bad "bundleCli does not keep better-sqlite3 external"
printf '%s\n' "$BUNDLE" | grep -Fq -- '--external:drizzle-orm' || bad "bundleCli does not keep drizzle-orm external"
printf '%s\n' "$BUNDLE" | grep -Fq -- '--external:pg' || bad "bundleCli does not keep pg external"
PUBLISH=$(sed -n '/^publish_kiosk_build()/,/^}/p' "$SCRIPT")
[[ -n $PUBLISH ]] || bad "publish_kiosk_build function missing"
for needle in 'mv "$target" "$prev"' 'mv "$prev" "$target"' 'return 1'; do
  printf '%s\n' "$PUBLISH" | grep -Fq "$needle" || bad "publish_kiosk_build does not check/restore on failure: $needle"
done
[[ $(printf '%s\n' "$CLI_BUILD" | grep -Fc 'publish_kiosk_build "$tmp" || return 1') -ge 3 ]] || bad "build_kiosk_cli does not propagate publication failures on every branch"
if printf '%s\n' "$CLI_BUILD" | grep -Fq 'rm -rf /usr/local/lib/kiosk/.build.prev'; then
  bad "build_kiosk_cli deletes the previous build outside publish_kiosk_build"
fi
NO_BUILD=$(sed -n '/^no_kiosk_cli_build()/,/^}/p' "$SCRIPT")
[[ -n $NO_BUILD ]] || bad "no_kiosk_cli_build function missing"
for needle in 'return 1' 'rm -rf /usr/local/lib/kiosk/build'; do
  printf '%s\n' "$NO_BUILD" | grep -Fq "$needle" || bad "no_kiosk_cli_build missing: $needle"
done
[[ $(printf '%s\n' "$CLI_BUILD" | grep -Fc 'no_kiosk_cli_build "$stage_dir" "$publish" "$required"') -ge 3 ]] || bad "build_kiosk_cli does not fail staged or required rebuilds without a replacement"
for needle in 'prepareStandalone(appDir)' 'linkRuntimeNodeModules(appDir)' 'process.exit(1)'; do
  printf '%s\n' "$PREP" | grep -Fq "$needle" || bad "t_prepare_standalone does not propagate service failure: $needle"
done

# Deploy probe: swapping source preserves configured device data, keeps the
# previous tree until commit, restores it, and replaces an empty destination
# without nesting the checkout.
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
{
  printf '%s\n' 'set -Eeuo pipefail'
  sed -n '/^configured_data_dir()/,/^}/p' "$SCRIPT"
  sed -n '/^preserve_device_data()/,/^}/p' "$SCRIPT"
  sed -n '/^activate_staged_app()/,/^}/p' "$SCRIPT"
  sed -n '/^restore_previous_app()/,/^}/p' "$SCRIPT"
  sed -n '/^commit_previous_app()/,/^}/p' "$SCRIPT"
  cat <<'PROBE'
WORK=$1
app="$WORK/app"
stage="$WORK/app.stage.1"
mkdir -p "$app/.data/assets" "$stage"
printf 'old-db\n' > "$app/.data/frame.db"
printf 'asset\n' > "$app/.data/assets/banner.png"
printf 'v1\n' > "$app/package.json"
printf 'new\n' > "$stage/package.json"
printf 'FRAME_DATA_DIR=%s/.data\n' "$app" > "$WORK/frame.env"
export FRAME_ENV_PATH="$WORK/frame.env"

activate_staged_app "$app" "$stage"
[[ -f "$app/package.json" ]] || exit 10
[[ -f "$app/.data/frame.db" ]] || exit 11
[[ -f "$app/.data/assets/banner.png" ]] || exit 12
[[ -d "$app.old" && -f "$app.old/package.json" ]] || exit 13

restore_previous_app "$app"
[[ ! -d "$app.old" ]] || exit 20
[[ $(cat "$app/package.json") == v1 ]] || exit 21
[[ -f "$app/.data/frame.db" ]] || exit 22

stage="$WORK/app.stage.2"
mkdir -p "$stage"
printf 'v2\n' > "$stage/package.json"
activate_staged_app "$app" "$stage"
[[ -f "$app/.data/frame.db" ]] || exit 30
commit_previous_app "$app"
[[ ! -d "$app.old" ]] || exit 31
[[ $(cat "$app/package.json") == v2 ]] || exit 32

empty="$WORK/empty"
stage="$WORK/app.stage.3"
mkdir -p "$empty" "$stage"
printf 'clone\n' > "$stage/package.json"
activate_staged_app "$empty" "$stage"
[[ -f "$empty/package.json" ]] || exit 40
[[ ! -d "$empty/app.stage.3" ]] || exit 41
restore_previous_app "$empty"
[[ -d "$empty" && -z "$(ls -A "$empty")" ]] || exit 42

retains_quoted() {
  local name=$1 line=$2
  local base="$WORK/$name"
  local qapp="$base/app" qstage="$base/app.stage.1"
  mkdir -p "$qapp/.data" "$qstage"
  printf 'old-db\n' > "$qapp/.data/frame.db"
  printf 'v1\n' > "$qapp/package.json"
  printf 'new\n' > "$qstage/package.json"
  printf '%s\n' "$line" > "$base/frame.env"
  export FRAME_ENV_PATH="$base/frame.env"
  activate_staged_app "$qapp" "$qstage" || return 1
  [[ -f "$qapp/.data/frame.db" ]] || return 1
  commit_previous_app "$qapp"
  [[ ! -d "$qapp.old" ]] || return 1
}
retains_quoted double "FRAME_DATA_DIR=\"$WORK/double/app/.data\"" || exit 50
retains_quoted single "FRAME_DATA_DIR='$WORK/single/app/.data'" || exit 51
PROBE
} > "$WORK/probe.sh"
if bash "$WORK/probe.sh" "$WORK"; then
  ok "deploy swap preserves data, restores failures, and handles empty dirs"
else
  bad "deploy swap probe failed"
fi

# Standalone preparation must stop on a failed copy before swapping the app's
# node_modules symlink, so t_build_app can restore the previous tree. The probe
# runs the extracted t_prepare_standalone against the real shared service.
{
  printf '%s\n' 'set -Eeuo pipefail'
  sed -n '/^find_tsx()/,/^}/p' "$SCRIPT"
  sed -n '/^t_prepare_standalone()/,/^}/p' "$SCRIPT"
  cat <<'PROBE'
WORK=$1
REPO=$2
make_app() {
  local app=$1
  local standalone="$app/.next/standalone"
  mkdir -p "$app/.next/static" "$standalone/.next" "$app/drizzle/sqlite" \
    "$app/node_modules/drizzle-orm" "$app/lib/kiosk" \
    "$standalone/node_modules/.pnpm/better-sqlite3@13.0.0/node_modules/better-sqlite3"
  cp "$REPO/lib/kiosk/standalone.ts" "$app/lib/kiosk/standalone.ts"
  printf 'server\n' > "$standalone/server.js"
  printf 'migration\n' > "$app/drizzle/sqlite/0000_init.sql"
  printf '{}\n' > "$standalone/node_modules/.pnpm/better-sqlite3@13.0.0/node_modules/better-sqlite3/package.json"
  printf 'module.exports = {}\n' > "$app/node_modules/drizzle-orm/index.cjs"
  printf 'asset\n' > "$app/.next/static/app.js"
}
bad_app="$WORK/prep-bad"
make_app "$bad_app"
rm "$bad_app/.next/standalone/server.js"
export DSCOS_APP_DIR="$bad_app"
if t_prepare_standalone; then exit 10; fi
[[ -d "$bad_app/node_modules/drizzle-orm" && ! -L "$bad_app/node_modules" ]] || exit 11

good_app="$WORK/prep-good"
make_app "$good_app"
export DSCOS_APP_DIR="$good_app"
t_prepare_standalone || exit 12
[[ -L "$good_app/node_modules" ]] || exit 13
[[ "$(readlink "$good_app/node_modules")" == ".next/standalone/node_modules" ]] || exit 14
[[ -L "$good_app/.next/standalone/node_modules/better-sqlite3" ]] || exit 15
PROBE
} > "$WORK/standalone-probe.sh"
if PATH="$REPO/node_modules/.bin:$PATH" bash "$WORK/standalone-probe.sh" "$WORK" "$REPO"; then
  ok "standalone preparation delegates to the shared service and swaps node_modules only after success"
else
  bad "standalone preparation probe failed"
fi

(( fail == 0 )) && echo "ALL PASS"
exit "$fail"
