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

(( fail == 0 )) && echo "ALL PASS"
exit "$fail"
