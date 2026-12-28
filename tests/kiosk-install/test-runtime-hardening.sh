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
for needle in '.next/static' 'public' 'drizzle' '.next/cache' 'drizzle-orm' 'better-sqlite3' \
    'ln -s .next/standalone/node_modules'; do
  printf '%s\n' "$PREP" | grep -Fq "$needle" || bad "t_prepare_standalone missing: $needle"
done
BUILD=$(sed -n '/^t_build_app()/,/^}/p' "$SCRIPT")
printf '%s\n' "$BUILD" | grep -Fq 't_prepare_standalone' || bad "t_build_app does not prepare the standalone runtime"

# D10: installer clears apt lists, npm and pnpm caches.
CLEAN=$(sed -n '/^t_apt_clean()/,/^}/p' "$SCRIPT")
for needle in '/var/lib/apt/lists' '/root/.npm' '/root/.local/share/pnpm' '/root/.cache' '/home/kiosk/.npm'; do
  printf '%s\n' "$CLEAN" | grep -Fq "$needle" || bad "t_apt_clean missing: $needle"
done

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
BUILD=$(sed -n '/^t_build_app()/,/^}/p' "$SCRIPT")
printf '%s\n' "$BUILD" | grep -Fq 'restore_previous_app' || bad "t_build_app does not restore the previous runtime on failure"
printf '%s\n' "$BUILD" | grep -Fq 'commit_previous_app' || bad "t_build_app does not commit the replacement after validation"

# The compiled CLI resolves @/ aliases by bundling with esbuild and bundles
# zod so standalone node_modules does not need a top-level zod package.
CLI_BUILD=$(sed -n '/^build_kiosk_cli()/,/^}/p' "$SCRIPT")
printf '%s\n' "$CLI_BUILD" | grep -Fq -- '--bundle' || bad "build_kiosk_cli does not bundle the CLI"
printf '%s\n' "$CLI_BUILD" | grep -Fq -- '--alias:@=' || bad "build_kiosk_cli does not resolve @/ aliases"
if printf '%s\n' "$CLI_BUILD" | grep -Fq -- '--packages=external'; then
  bad "build_kiosk_cli still externalizes every package, including zod"
fi
printf '%s\n' "$CLI_BUILD" | grep -Fq -- '--external:better-sqlite3' || bad "build_kiosk_cli does not keep better-sqlite3 external"
printf '%s\n' "$CLI_BUILD" | grep -Fq -- '--external:drizzle-orm' || bad "build_kiosk_cli does not keep drizzle-orm external"
printf '%s\n' "$CLI_BUILD" | grep -Fq -- '--external:pg' || bad "build_kiosk_cli does not keep pg external"
PUBLISH=$(sed -n '/^publish_kiosk_build()/,/^}/p' "$SCRIPT")
[[ -n $PUBLISH ]] || bad "publish_kiosk_build function missing"
for needle in 'mv "$target" "$prev"' 'mv "$prev" "$target"' 'return 1'; do
  printf '%s\n' "$PUBLISH" | grep -Fq "$needle" || bad "publish_kiosk_build does not check/restore on failure: $needle"
done
[[ $(printf '%s\n' "$CLI_BUILD" | grep -Fc 'publish_kiosk_build "$tmp" || return 1') -ge 3 ]] || bad "build_kiosk_cli does not propagate publication failures on every branch"
if printf '%s\n' "$CLI_BUILD" | grep -Fq 'rm -rf /usr/local/lib/kiosk/.build.prev'; then
  bad "build_kiosk_cli deletes the previous build outside publish_kiosk_build"
fi
for needle in 'cp -a "${app_dir}/.next/static" "${standalone}/.next/static" ||' \
    'cp -a "${app_dir}/public" "${standalone}/public" ||' \
    'cp -a "${app_dir}/drizzle" "${standalone}/drizzle" ||' \
    'cp -aL "${app_dir}/node_modules/drizzle-orm" "${nm}/drizzle-orm" ||' \
    'ln -sfn "$rel" "${nm}/better-sqlite3" || return 1' \
    'rm -rf "${app_dir}/node_modules" || return 1' \
    'ln -s .next/standalone/node_modules "${app_dir}/node_modules" || return 1'; do
  printf '%s\n' "$PREP" | grep -Fq "$needle" || bad "t_prepare_standalone does not propagate failure: $needle"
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
PROBE
} > "$WORK/probe.sh"
if bash "$WORK/probe.sh" "$WORK"; then
  ok "deploy swap preserves data, restores failures, and handles empty dirs"
else
  bad "deploy swap probe failed"
fi

# Standalone preparation must stop on a failed copy before swapping the app's
# node_modules symlink, so t_build_app can restore the previous tree.
{
  printf '%s\n' 'set -Eeuo pipefail'
  sed -n '/^t_prepare_standalone()/,/^}/p' "$SCRIPT"
  cat <<'PROBE'
WORK=$1
app="$WORK/prep-app"
standalone="$app/.next/standalone"
mkdir -p "$app/.next/static" "$standalone/.next" "$app/drizzle/sqlite" \
  "$app/node_modules/drizzle-orm" \
  "$standalone/node_modules/.pnpm/bs@1/node_modules/better-sqlite3"
printf 'server\n' > "$standalone/server.js"
printf 'migration\n' > "$app/drizzle/sqlite/0000_init.sql"
printf '{}\n' > "$standalone/node_modules/.pnpm/bs@1/node_modules/better-sqlite3/package.json"
printf 'asset\n' > "$app/.next/static/app.js"
export DSCOS_APP_DIR="$app"
cp() {
  case "$*" in
    *".next/static"*) return 1 ;;
  esac
  command cp "$@"
}
if t_prepare_standalone; then exit 10; fi
[[ -d "$app/node_modules/drizzle-orm" && ! -L "$app/node_modules" ]] || exit 11
PROBE
} > "$WORK/standalone-probe.sh"
if bash "$WORK/standalone-probe.sh" "$WORK"; then
  ok "standalone preparation propagates copy failures before swapping node_modules"
else
  bad "standalone preparation probe failed"
fi

(( fail == 0 )) && echo "ALL PASS"
exit "$fail"
