# Kiosk CLI and frame management reference

A digital frame is a small Debian machine that shows one page of this
application full screen. This document covers the whole lifecycle: installing
a frame, configuring it, managing its services, and recovering from problems.

The tooling has two layers:

| Layer | Entry point | Role |
|---|---|---|
| Bootstrap | `install.sh` (runs `install-kiosk.sh`) | One-time provisioning of a fresh Debian 12/13 machine |
| Runtime | `kiosk` and `mural` CLIs | Day-2 management on an installed frame; `mural` adds storage commands |

The CLI is a TypeScript program (`lib/kiosk/cli.ts`) installed to
`/usr/local/bin/kiosk` and `/usr/local/bin/mural`. The installer precompiles it
to plain JavaScript in `/usr/local/lib/kiosk`, so both commands start with bare
`node` instead of re-transpiling the sources through `tsx` on every invocation.
When no compiled build exists (for example before dependencies are installed),
it falls back to running the deployed source in `/opt/dscos` through `tsx`.

## Install a frame

On a fresh Debian 12/13 machine (x86 thin clients such as the Dell Wyse 3040
are the target; needs at least 1 GB RAM and 1.5 GB free disk):

```bash
curl -fsSL https://raw.githubusercontent.com/itariro/digital-signage-content-os/main/install.sh | sudo bash
```

`install.sh` downloads the repository tarball, unpacks it to `/opt/dscos`,
verifies the tree, and runs `install-kiosk.sh`. It needs `curl` and `tar` and
must run as root.

From an existing checkout, run the installer directly:

```bash
sudo bash install-kiosk.sh
```

### Installer options

Pass installer options after `-s --` (or run them directly against
`install-kiosk.sh`). Example:

```bash
curl -fsSL https://raw.githubusercontent.com/itariro/digital-signage-content-os/main/install.sh | sudo bash -s -- --rotate right --tz Australia/Melbourne --yes
```

| Option | Meaning | Default |
|---|---|---|
| `URL` (positional) | Page the frame displays | `http://127.0.0.1:3000/frame/home` |
| `-r, --rotate DIR` | Screen rotation: `normal`, `left`, `right`, `inverted`. `left` and `right` give portrait | `left` |
| `-o, --output NAME` | xrandr output, e.g. `DP-1` | first connected output |
| `-m, --mode WxH` | Force a resolution, e.g. `1440x2560` | monitor's preferred mode |
| `--scale FACTOR` | The installer accepts this flag for compatibility; Surf has no scale factor, and `session.sh` ignores the value | empty |
| `--touch` | Rotate touchscreen input to match the display | off |
| `--console-url URL` | Console base URL for frame enrollment | empty |
| `--enroll-code CODE` | One-time enrollment code; pulls per-frame keys from the console | empty |
| `--tz ZONE` | System timezone (IANA name) | unchanged |
| `--time-server HOST` | Sync the clock to a LAN time server with chrony and set `CANVAS_CLOCK_SOURCE=system`. Use one server for every frame on a canvas | console offset |
| `--restart-hours N` | Restart the browser every N hours to contain memory growth; `0` = never | 24 |
| `--no-zram` | Skip compressed-RAM swap setup | zram on |
| `-y, --yes` | No confirmations, no reboot prompt | interactive |
| `--reboot` | Reboot automatically when finished | prompt |
| `-n, --dry-run` | Preview the plan; changes nothing | off |
| `--plain` / `--fast` | Plain output / no pacing delays | animated |
| `--update-runtime` | Ensure Node >= 24, refresh installed helpers and unit files only | off |
| `--finalize-runtime` | Finish legacy display cleanup after an update commits | off |
| `--runtime-files` | Print the files that `--update-runtime` replaces | off |
| `--build-cli` | Rebuild only the compiled management CLI | off |
| `-h, --help` | Show usage | |

The installer installs Node.js 24 LTS from NodeSource when the system has no
Node 24 at `/usr/bin/node`. The app service and updater use that runtime.

Re-running the installer is safe. It overwrites `/etc/kiosk/kiosk.conf`, so
edit settings with `kiosk config set` instead of re-running.

`--dry-run` on `install-kiosk.sh` itself needs no root. Through the wrapper it
still does, because the wrapper places files in `/opt/dscos` before handing
off; for a root-free preview, download `install-kiosk.sh` and run
`bash install-kiosk.sh -n` directly.

### Choosing the installed version

`install.sh` reads two environment variables:

| Variable | Effect |
|---|---|
| `KIOSK_REF` | Branch or tag to download. Applies only when the source is downloaded fresh |
| `KIOSK_APP_DIR` | Where the source is placed (default `/opt/dscos`) |

Set them between `sudo` and `bash`, not before `sudo`. Sudo's default
`env_reset` strips variables set on the `sudo` command itself.

```bash
curl -fsSL https://raw.githubusercontent.com/itariro/digital-signage-content-os/main/install.sh | sudo KIOSK_REF=v0.8 bash
```

To refresh an installed frame's source, delete `/opt/dscos` and re-run the
one-liner (or point it at a new `KIOSK_REF` after deleting). Re-runs with an
existing `/opt/dscos` reuse that tree and never download.

### Versioning policy

The product is in beta until a polished release earns `v1.0`. Until then:

- Releases use full semver tags: `vX.Y.Z`, optionally with a prerelease
  suffix such as `v0.13.1-rc.1`. `package.json` `version` is the tag without
  the `v`, so tag `v0.13.1` ships version `0.13.1`.
- `v0.8` was the last two-part tag and is read as `0.8.0`. New releases always
  use three parts.
- Prereleases are GitHub prereleases. `kiosk update check` and the daily timer
  use `/releases/latest`, which excludes them. Install one explicitly with
  `kiosk update apply --version 0.13.1-rc.1 --yes`.
- Publishing a stable release makes it the latest release. Publishing a
  prerelease never does.
- Pins follow the tag: `KIOSK_REF=v0.13.1` for this release.
- The installer's `INSTALLER_VERSION` (`2.3`) and the sync protocol's
  `apiVersion` are separate version spaces. They do not track product tags.

### What the installer sets up

| Component | Location | Notes |
|---|---|---|
| Kiosk user | `kiosk` | No password, no interactive sudo; owns the browser session |
| Application service | `dscos.service` | Runs `/usr/bin/node .next/standalone/server.js` on port 3000, restarts always, data in `/var/lib/dscos/data` |
| Display session | `getty@tty1` + `/usr/local/bin/kiosk-xinit` + `/usr/local/lib/kiosk/session.sh` | Auto-login on tty1 starts Xorg as root, then `session.sh` runs as `kiosk`, opens the frame URL fullscreen in Surf, applies and re-checks rotation, and supervises and restarts the browser on exit |
| Browser lockdown | Surf session configuration | Surf is a minimal WebKitGTK viewer with no extensions or sign-in; the session enforces a single fullscreen URL. The installer removes legacy Chromium policies |
| Remote action helper | `/usr/local/bin/dscos-remote-action` + `/etc/sudoers.d/dscos-remote` | Fixed privileged action vocabulary for console remote commands, including a bounded `dscos` journal reader; the only sudo grant for `kiosk` |
| Config file | `/etc/kiosk/kiosk.conf` | Root-owned, mode 0644 (the kiosk user's browser session reads it at runtime); secrets stored as `KIOSK_SECRET_*` and redacted in CLI output |
| Management CLI | `/usr/local/bin/kiosk`, `/usr/local/bin/mural` | This document; `mural` adds storage commands |
| Session helper | `/usr/local/bin/kiosk-ctl` | Low-level browser/session control (see below) |
| Standby timers | `kiosk-standby-on/off.timer` | systemd, persistent across reboots |
| Storage wear | journald to RAM (50 MB cap), Surf cache on tmpfs, zram swap | Sized for eMMC devices |

After install, reboot. The machine logs in automatically and shows the frame.

## The `kiosk` CLI

```text
kiosk help              Show usage
kiosk status            Service state plus full config (secrets redacted)
kiosk doctor            Diagnostics: config validity, process, port, HTTP
kiosk enroll            Pair the frame with the console (see "Pair the frame")
kiosk password          Set the frame-local admin password (management-port mutations)
kiosk logs              Tail the dscos or getty@tty1 journal
kiosk version           Show app, installer, and OS versions
kiosk uninstall --yes   Remove kiosk services, config, and user (destructive)
mural storage ...       Report disk use and run manual GC (see "Storage management")
```

Global options: `--json` for machine-readable output (most commands already
print JSON), `--yes` to skip confirmations on destructive actions.

Exit codes: `0` success, `1` validation failure, unhealthy health report, or
command failure, `2` usage error (missing arguments, unknown subcommand,
confirmation required).

### Application service

```text
kiosk app start | stop | restart    Manage dscos.service
kiosk app health                    Process, port, HTTP, and config checks
kiosk app logs [--lines N]          Journal for the app service (default 100 lines)
```

`app health` returns a report with state `healthy`, `degraded`, or `failed`.
The four core checks (process, port, HTTP, config) are critical: any one
failing makes the whole report `failed`. It exits non-zero when unhealthy, so
it works as a monitoring hook.

`app start` and `app restart` wait for the frame URL to answer before
restarting the Surf browser, so the frame reloads `frameUrl` instead of
keeping a stale failed page or showing a boot-time error page. The reload
is best effort: when the frame page does not answer in time the command
says so and leaves the current page up, and when Surf cannot be signalled
it reports the refresh as unconfirmed. Run `kiosk app health` and check
`journalctl -t kiosk` if the picture stays stale. The same gated reload
happens after `update apply`, `enroll`, and `password` restarts the app.
`systemctl restart dscos` alone never refreshes the picture.

### Pair the frame

```text
kiosk enroll <console-url> <CODE>   Redeem a one-time code, write /etc/dscos/frame.env, restart the app
kiosk password <secret>             Set the frame-local admin password (management-port mutations)
```

A freshly installed frame shows its own page but stays unpaired; sync stays off
until you enroll. In the console web UI, open "Add a frame" and click "Issue
enrollment code". The code expires after 15 minutes and works exactly once.
Run the printed command on the frame as root:

```bash
sudo kiosk enroll https://console.example.com A1B2C3D4E5F6
```

`enroll` sends the code to `POST /api/enroll` on the console and writes the
returned keys to `/etc/dscos/frame.env` (mode 0640, root:kiosk): `FRAME_MODE=instance`,
`SYNC_ENABLED=true`, `SYNC_ENDPOINT`, `INSTANCE_ID`, `SYNC_TOKEN` (the device
token), `FRAME_ADMIN_SECRET`, and the Clerk publishable key when the console
sends one. At build time, the installer reads only `NEXT_PUBLIC_*` values
literally from this file, so dollar signs in private values are never expanded
as shell syntax. At runtime, systemd loads the environment file for the app.
After it writes, `enroll` restarts the app.

Enrollment requires an https console URL. Plain http is accepted only for
loopback development addresses (`localhost`, `127.0.0.1`, `::1`). The response
is schema-checked before anything is written, so a malformed bundle leaves
`frame.env` untouched.

Failures never leave a half-written file. If the console is unreachable or the
code is dead (invalid, expired, or already used), `enroll` exits non-zero and
leaves `frame.env` untouched, with a message that says which it was and how to
issue a fresh one. For an existing instance, click "Reissue code (rotate)" on
the console card and enroll with the new code. Rotating invalidates every older
code for that instance, so use the newest one.

If root cannot resolve or set the kiosk group after a successful write, `enroll`
prints a warning with the `chown` command and exits 0. The bundle is already in
place; fix ownership without issuing another code.

`kiosk password <secret>` sets the frame-local admin password used for
management-port mutations (see "Two ports on a frame"). It writes
`FRAME_ADMIN_SECRET` and the scrypt `FRAME_ADMIN_HASH` together in one atomic
file update. It keeps a valid secret already in `frame.env`, otherwise writes a
valid `FRAME_ADMIN_SECRET` from the environment, otherwise generates one. An
invalid stored secret is replaced with a warning. Passwords shorter than 8
characters are rejected and nothing is written. The app restarts on Linux.
Password setup and reset are CLI-only; the browser sign-in page does not offer a
password change flow.

### Two ports on a frame

A frame exposes two HTTP entry points served by the same Next.js process:

| Port | Who reaches it | What it serves |
|---|---|---|
| `localhost:3000` | The frame's own Surf browser | Display pages, Clerk-protected as today |
| LAN address `:<mgmtPort>` (default 8808) | Anyone on the frame's network | Display pages, the editor, and frame-local admin APIs |

The app binds `localhost:3000` only. A TCP forwarder (`lib/mgmt-port.ts`)
listens on `KIOSK_MGMT_PORT`, pipes each connection into the local app, and
preserves the TCP source address. Rate limiting treats every management-port
client as one local bucket unless `TRUST_PROXY` is enabled (see the operations
guide). The proxy gates routes by the `Host` header port:

- Requests without the management port in `Host` behave exactly as they did
  before this feature existed.
- On the management port, reads work, but every mutation returns `401` until
  you set a frame-local admin password with `kiosk password`. After that, the
  editor shows a local sign-in page. Entering the frame password creates an
  HTTP-only session cookie that authorizes mutations from that browser. Password
  setup and recovery stay on the frame's command line.
- The console web UI (`/console`) and console-only APIs (`/api/instances`)
  answer on neither port of a frame. They live on the console deployment.

A request to the frame's own loopback address cannot pass the management-port
gate, so plugging a keyboard into the frame does not grant write access.

The gate is active only when `KIOSK_MGMT_PORT` is set. Console deployments
leave it unset and run Clerk-protected on one port as before.

Invalid `KIOSK_MGMT_PORT` or `PORT` values are logged and start no forwarder;
the display keeps running. If `FRAME_ADMIN_HASH` is set but
`FRAME_ADMIN_SECRET` is missing or invalid, the management surface stays
read-only and login returns 401. Changing mgmtPort requires restarting the app service; the forwarder reads KIOSK_MGMT_PORT at startup.

The management port also serves the frame's own "This frame" dashboard. It
shows local telemetry, sync state, canvas state, and recent local commands. It
does not expose console fleet administration, enrollment codes, conflict
resolution, or the hosted console command queue.

### Configuration

```text
kiosk config show                 Redacted config as JSON
kiosk config validate             Check values without writing
kiosk config set <key> <value>    Validate before write
kiosk config export               JSON snapshot with secrets redacted
kiosk config restore <file>       Replace config from a JSON file
```

`config set` rejects invalid values before touching the file. Booleans accept
`true`, `1`, or `yes`. Unknown keys are refused, not created.

`config export` replaces every `secrets.*` value with a placeholder, so it is
a snapshot for inspection, not a backup. Restoring an exported file writes
those placeholders over the real secrets. To back up configuration with
secrets, copy `/etc/kiosk/kiosk.conf` itself and store it as you would any
credential.

Keys (dot notation, CLI key = file variable):

| Key | Variable | Type | Default |
|---|---|---|---|
| `frameUrl` | `KIOSK_URL` | http(s)/file URL | `http://127.0.0.1:3000/frame/home` |
| `appPort` | `KIOSK_PORT` | integer 1-65535 | `3000` |
| `rotate` | `KIOSK_ROTATE` | `normal` / `left` / `right` / `inverted` | `left` |
| `output` | `KIOSK_OUTPUT` | xrandr name or empty (auto) | empty |
| `mode` | `KIOSK_MODE` | `WxH` or empty | empty |
| `scale` | `KIOSK_SCALE` | number or empty (ignored by Surf) | empty |
| `touch` | `KIOSK_TOUCH` | boolean | `false` |
| `restartHours` | `KIOSK_RESTART_HOURS` | non-negative integer, 0 = never | `24` |
| `timezone` | `KIOSK_TIMEZONE` | IANA name or empty | empty |
| `logLevel` | `KIOSK_LOG_LEVEL` | `error` / `warn` / `info` / `debug` | `info` |
| `netWait` | `KIOSK_NET_WAIT` | seconds to wait for the URL at boot | `60` |
| `displayWait` | `KIOSK_DISPLAY_WAIT` | seconds to wait for the monitor | `30` |
| `extraFlags` | `KIOSK_EXTRA_FLAGS` | reserved browser flags; `session.sh` does not apply them | empty |
| `updateChannel` | `KIOSK_UPDATE_CHANNEL` | `stable` (reserved) | `stable` |
| `cloudEndpoint` | `KIOSK_CLOUD_ENDPOINT` | sync endpoint URL | empty |
| `syncEnabled` | `KIOSK_SYNC_ENABLED` | boolean | `false` |
| `syncIntervalMinutes` | `KIOSK_SYNC_INTERVAL` | positive integer | `15` |
| `mgmtPort` | `KIOSK_MGMT_PORT` | integer 1-65535 | `8808` |
| `standby.enabled` | `KIOSK_STANDBY_ENABLED` | boolean | `true` |
| `standby.start` | `KIOSK_STANDBY_START` | `HH:MM` (24h) | `22:00` |
| `standby.end` | `KIOSK_STANDBY_END` | `HH:MM` (24h) | `06:00` |
| `standby.mode` | `KIOSK_STANDBY_MODE` | `display` (see below) | `display` |
| `secrets.<name>` | `KIOSK_SECRET_<NAME>` | string, redacted in output | |

The display session re-reads `kiosk.conf` each time the browser restarts.
Browser-side keys (`frameUrl`, `rotate`, `output`, `mode`, `scale`, `touch`)
take effect on the next browser cycle, which happens after `restartHours` or
immediately with `sudo kiosk-ctl restart`. `kiosk app restart` manages the
application service, not the browser. Note that the service's listening port
comes from the systemd unit (`Environment=PORT=3000`), not from
`kiosk.conf`: `appPort` sets which port `kiosk app health` probes. To move
the application itself, edit the unit (`sudo systemctl edit dscos`, set
`Environment=PORT=...`), run `sudo systemctl daemon-reload` and
`kiosk app restart`, then set `appPort` to the same value so health checks
agree. Finally update `frameUrl` to the new address and restart the browser
(`sudo kiosk-ctl restart`), or the frame keeps opening the old port and
shows a connection error while the service runs fine.

### Overnight standby

```text
kiosk standby status                    In-window? Next transition time
kiosk standby enable | disable
kiosk standby schedule                  Current window
kiosk standby schedule set <a> <b>      HH:MM HH:MM, may cross midnight
```

Standby is implemented with two systemd timers that turn the display off
(DPMS) at the start time and on at the end time. Timers are persistent, so a
frame that was off across the scheduled time catches up on boot, and the
schedule survives reboots. The device itself stays running and reachable for
recovery. `standby.mode` defaults to `display`; the other modes
(`app`, `shutdown`) are config-level reservations and are not wired to
behavior yet.

### Cloud sync

```text
kiosk sync status                              Enabled, endpoint (redacted), interval
kiosk sync configure --endpoint URL [--interval N] [--enable|--disable]
kiosk sync now                                 Reachability probe against the endpoint
```

`sync configure` validates the endpoint URL and interval before writing to
`kiosk.conf`. `sync now` is a reachability probe (HTTP request, 10 s timeout;
2xx/3xx counts as OK). The running sync engine lives in the application
(`lib/sync/worker.ts`) and is configured through environment variables
instead: `SYNC_ENABLED`, `SYNC_ENDPOINT`, `SYNC_TOKEN`, `INSTANCE_ID`, and
`SYNC_INTERVAL_MINUTES`. It starts when the frame boots in instance mode with
those values set. The CLI's sync settings are the device-side record plus the
probe; they are not yet wired to the service's environment.

### Canvas fast poll

Canvas delivery uses a second pull timer in the app service. It runs beside the
15 minute sync worker. Set these values in `/etc/dscos/frame.env` as root and
restart the app with `kiosk app restart`:

```bash
CANVAS_POLL_ACTIVE_SECONDS=5
CANVAS_POLL_IDLE_SECONDS=30
```

`CANVAS_POLL_ACTIVE_SECONDS` applies while the frame has a pending, scheduled,
or live canvas deployment or an identify request. `CANVAS_POLL_IDLE_SECONDS`
applies when it has no canvas work. Set either value to `0` to disable that fast
poll and fall back to the regular sync interval from `SYNC_INTERVAL_MINUTES`
(default `15` minutes). Check the Status tab in the console to see whether
reports arrive within the expected 5 seconds.

The app also probes `GET /api/sync/time` every 2 seconds with the instance token
using the serial timer helper, so console processing time is excluded from the
clock offset and many frames do not share the public `/api/time` quota. A frame
on an older console without the sync route keeps clock samples from sync pulls.
A frame installed with `--time-server HOST` sets `CANVAS_CLOCK_SOURCE=system`
in `/etc/dscos/frame.env`. It skips the console clock probe and applies no
request-timing correction, because chrony keeps the OS clock in step with the
shared LAN server. Leave the variable unset to keep console offset sampling.

## Storage management

`mural` is the same CLI bundle as `kiosk` plus the storage commands. The `kiosk` entry point refuses `storage`; run those commands through `mural`.

- `mural storage report [--json]` shows free space, target space, bytes by root, installed runtime bytes, BleachBit availability, missing cleaner IDs (`missingCleaners`), and pending trash batches. It does not write.
- `mural storage gc --dry-run [--json]` prints every candidate, its tier, provider, reason, and projected bytes. It does not write. The plan lists all candidates; apply stops once the free-space target is reached.
- `mural storage gc --yes [--json]` acquires the update lock, rechecks candidates, moves native paths into same-filesystem trash, removes that trash when the free-space target still needs it, then runs allowlisted BleachBit cleanup if more space is needed. Pending trash batches are also subject to the same stop condition and may remain when the target is already met.

GC is manual. No timer or daemon runs it. The default target is 2 GiB free on filesystems of at least 7 GiB, which covers 8 GB devices, or 20 percent of total space capped at 2 GiB on smaller filesystems.

Tier 1 reclaims stale update staging, completed runtime snapshots older than 7 days except the newest, app backups beyond the last-known-good copy, database backups beyond the 3 newest, display history older than 7 days, expired canvas state, previous trash batches, and allowlisted OS caches. Tier 2 adds uploads, media, canvas assets, and asset files older than 30 days with no database reference.

The live database, current `/opt/dscos`, `state.json`, `lock.db`, incomplete runtime snapshots, `/etc/kiosk/kiosk.conf`, `/etc/dscos/frame.env`, the minimum backup set, and referenced content are never deleted.

Exit codes: 0 success, 1 runtime error or lock contention, 2 usage or missing `--yes`, 3 apply finished with candidate failures. If power is lost after rename, the next `report` lists pending trash and the next successful `gc --yes` removes it.

### Updates

```text
kiosk update check                       Check GitHub releases for updates
kiosk update apply [--version V] [--yes] Download and apply an update
kiosk update rollback                    Roll back to last known good
kiosk update enable|disable              Toggle daily auto-update timer
kiosk update status                      Show auto-update timer status
```

`apply` verifies the staged app and its version, checks that the staging tree
contains the standalone server, snapshots the installed runtime helpers and unit
files, refreshes them (including `mural`, `kiosk-xinit`, the getty override, and
the remote action helper), switches `/opt/dscos`, restarts `dscos`, and checks
`/api/health`. After a successful switch it clears apt, npm, and pnpm caches.
The standalone service requires Node 24. If the helper install, the switch, the
state write, the restart, or the health check fails, it restores both the
previous app and the previous runtime files. `rollback` restores the app and
runtime backup saved by the last successful apply and health-checks them.
Backups live under `/var/lib/dscos-updates/backup/` and
`/var/lib/dscos-updates/runtime-backup/`, and update state is in
`/var/lib/dscos-updates/state.json`.

The updater refuses rollback to a Chromium-era runtime after it purges the
legacy Chromium display stack. The command removes the old backup and snapshot
and tells the operator to run `kiosk update apply --yes`. Surf-era rollback
stays available.

An apply that stops during the runtime refresh leaves its snapshot marked
incomplete. The next apply restores that snapshot before it takes a new one, so
a retry never saves partly replaced helpers as the rollback target. Snapshots
from finished updates are kept for rollback but are not restored. If recovery
cannot move the old app back, or cannot restore the helpers, the backup and
snapshot stay recorded in `state.json`; `kiosk update rollback` resumes from
where recovery stopped.

Runtime updates preserve operator choices. A timer disabled with
`kiosk update disable` stays disabled, a masked timer stays masked, and a
schedule disabled with `KIOSK_STANDBY_ENABLED=0` keeps its standby timers
stopped; the unit files are still refreshed so a later `kiosk update enable`
or config change works. A runtime update fails and rolls the runtime back when
it cannot enable `dscos` or a timer it needs, when it cannot read the
enablement state it is about to preserve, or when `kiosk.conf` cannot be
sourced, because a frame that reboots with the app disabled or sleeps against
the operator's schedule never comes back. Alongside the files, the snapshot
records each managed timer's enabled and active state, and a rollback replays
it, so a timer that the update started does not keep running after the old
runtime returns.

The update lock is an OS-held SQLite lock at
`/var/lib/dscos-updates/lock.db`. The kernel releases it when the update
process exits, so an interrupted update does not block the next manual or
scheduled run.

`update check` and the daily timer follow the latest stable GitHub release.
Prereleases are never selected automatically. To install one on a test frame,
name it explicitly:

```bash
sudo kiosk update apply --version 0.13.1-rc.1 --yes
```

### Device

```text
kiosk device info                       OS, arch, hostname
kiosk device restart                    Requires --yes
kiosk device shutdown                   Requires --yes
```

The `--yes` guard prevents accidental shutdown/restart from a stray terminal
command on a machine that may have no keyboard attached.

## Remote commands and telemetry

Frames report telemetry during each sync cycle. The frame administration
console lists enrolled frames in a sidebar with connection state and CPU,
memory, and disk use, plus All, Online, and Offline filters. Selecting a frame
opens its dashboard with the latest telemetry, installed package versions,
sync and canvas state, open conflicts, and command history.

Connection state comes from the last report time. A report within the sync
interval plus 2 minutes is online, within twice that is stale, and older is
offline. A frame that never reported is `never_seen`.

The dashboard can queue these actions:

| Action | Effect |
|---|---|
| `sync_now` | Run a sync cycle immediately |
| `app_diagnostics` | Collect health checks and SQLite integrity; `payload.fix` checkpoints the WAL, re-queues failed sync items, and removes a stale update lock |
| `app_restart` | Restart `dscos.service` |
| `app_update_check` | Compare the installed version with the latest stable release |
| `app_update_apply` | Apply the latest update, or `payload.version` |
| `app_update_rollback` | Roll back to the last known good app and runtime |
| `device_reboot` | Reboot the device |
| `display_reload` | Send `SIGHUP` to Surf to reload the page |
| `db_checkpoint` | Run SQLite `integrity_check` and truncate the WAL |
| `clear_sync_errors` | Re-queue failed sync items; conflicts stay open on the console |
| `fetch_logs` | Read the last `payload.lines` (10-300, default 80) lines of the `dscos` journal through the privileged helper |

Frames claim pending commands on `POST /api/sync/telemetry`, mark delivery, and
post the result back to the console. Commands ride the sync cycle, so latency
follows `SYNC_INTERVAL_MINUTES`. `sync_now` runs a cycle after delivery but does
not claim other commands early.

`fetch_logs` calls `/usr/local/bin/dscos-remote-action logs <lines>` through
`sudo -n`. The helper validates the numeric line count (10-300) and runs
`journalctl -u dscos` as root, so the frame keeps `kiosk` out of the
`systemd-journal` group and can read only the app service journal. If the
helper is missing or predates the `logs` action, such as on a source checkout,
the command falls back to running `journalctl -u dscos` directly as `kiosk`.

Privileged actions call `/usr/local/bin/dscos-remote-action` through `sudo -n`.
That helper accepts update apply, update rollback, app restart, device reboot,
and the bounded `logs` read. The other actions run inside the app service as
`kiosk`. Operators can cancel pending commands from the dashboard. A frame with
sync disabled does not claim commands.

## Low-level session helper: `kiosk-ctl`

`kiosk uninstall --yes` removes services, update timer units, config, and the
kiosk user. It stops the autologin session, removes the tty1 override, reloads
systemd, then enables and restarts `getty@tty1` so the regular console login
prompt returns. To take a frame back manually: stop and disable
`dscos.service`, `kiosk-update.timer`, and the two standby timer units; stop
`getty@tty1` while keeping it enabled; remove the `kiosk-xinit` hook lines from
`/root/.profile` and `/root/.bash_profile`; delete `/etc/kiosk`,
`/usr/local/bin/kiosk`, `/usr/local/bin/mural`, `/usr/local/bin/kiosk-ctl`,
`/usr/local/bin/kiosk-xinit`, `/usr/local/bin/dscos-remote-action`,
`/etc/sudoers.d/dscos-remote`, `/usr/local/lib/kiosk`,
`/etc/systemd/system/getty@tty1.service.d/override.conf`,
`/var/lib/dscos-updates`, and `/opt/dscos`; run
`sudo systemctl daemon-reload`; enable and restart `getty@tty1` so the login
prompt returns; then remove the `kiosk` user.

For browser-session problems that the `kiosk` CLI does not cover:

```text
sudo kiosk-ctl status             getty + surf state, connected displays
sudo kiosk-ctl logs               Session journal + Surf log tail
sudo kiosk-ctl restart            Kill the browser; the session restarts it and re-reads config
sudo kiosk-ctl restart-session    Restart getty@tty1 (full session cycle)
```

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| Picture is upside down | Portrait rotation picked the wrong direction. `kiosk config set rotate right` (or `left`) and let the browser restart |
| Screen stays black at boot | Monitor reports late over DisplayPort. The session waits up to `displayWait` seconds and re-checks; raise `kiosk config set displayWait 60` if needed |
| Frame shows "site can't be reached" | The app URL did not answer within `netWait`. Check `kiosk app health`, then `kiosk app logs`; raise `netWait` for slow boots |
| HTTPS pages fail with certificate errors | Clock drift (dead RTC battery). `systemd-timesyncd` is enabled; the session waits for NTP before launching. Check `timedatectl` |
| Browser flapping or black screen after a power cut | The session restarts Surf when it exits. If X is wedged, run `sudo kiosk-ctl restart-session` |
| `kiosk update rollback` says rollback is unavailable | The update purged the Chromium-era display stack. Install the latest release with `sudo kiosk update apply --yes` |
| One-liner prints HTML or bash syntax errors | The URL served GitHub's page, not the file. Use the `raw.githubusercontent.com` form |
| One-liner download 404s | Bad `KIOSK_REF`, or the change is not on `main` yet |
| Re-run did not update the app | Existing `/opt/dscos` is reused by design. `sudo rm -rf /opt/dscos` and re-run with the desired `KIOSK_REF` |
| `KIOSK_REF=v0.8 sudo bash` had no effect | env_reset stripped it. Use `sudo KIOSK_REF=v0.8 bash` |
| Wrapper says target "has no package.json or install-kiosk.sh" | A previous partial tree. Remove `/opt/dscos` and re-run |
| Need to preview without touching a machine | `bash install-kiosk.sh -n` from a checkout (no root needed) |
| `doctor` reports config invalid | Fix the named field; `config validate` prints `field: message` pairs without writing |

Where to look for logs: `kiosk app logs` (application), `sudo kiosk-ctl logs`
(browser session), `journalctl -u dscos -f` (service), `/var/log/kiosk-install.log`
(installer).

## Security notes

- The browser runs as `kiosk` (no password). A compromised page cannot
  reconfigure the system. Surf is a minimal WebKitGTK viewer with no extensions
  or sign-in, and the session enforces a single fullscreen URL.
- The `kiosk` user has exactly one sudo grant, `/usr/local/bin/dscos-remote-action`,
  which accepts update apply, update rollback, app restart, device reboot, and a
  bounded 10-300 line read of the `dscos` journal. Console remote commands call
  it through `sudo -n`.
- `/etc/kiosk/kiosk.conf` is root-owned at mode 0644 because the kiosk
  user's browser session reads it at runtime. That means `KIOSK_SECRET_*`
  values in the file are readable by any local user ID on the device; the
  kiosk user has no sudo, and physical and LAN access are the real
  perimeter. CLI output and logs redact secrets.
- The install one-liner trusts the HTTPS/TLS channel to GitHub. Pin
  `KIOSK_REF` to a tag for reproducible deployments.
- The device stays reachable over the network during standby so operators can
  recover it; plan LAN exposure accordingly.

## Housekeeping commands

- `kiosk version`: show app, installer, and OS versions.
- `kiosk logs [--lines N] [--unit dscos|getty@tty1]`: tail the journal.
- `kiosk reset --yes`: reset config to defaults (backup kept as `kiosk.conf.bak`).
- `kiosk uninstall --yes`: stop/disable services, remove units, config, and the kiosk user.
