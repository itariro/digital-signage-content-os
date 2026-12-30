import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const script = fs.readFileSync(path.join(process.cwd(), 'install-kiosk.sh'), 'utf8')
const lanTime = script.match(/^t_lan_time\(\) \{[\s\S]*?^\}/m)?.[0] ?? ''
const tempDirs: string[] = []

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

function runLanTime(fail: '' | 'enable' | 'restart') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dscos-lan-time-'))
  tempDirs.push(dir)
  const envFile = path.join(dir, 'frame.env')
  fs.writeFileSync(envFile, 'FRAME_DATA_DIR=/var/lib/dscos/data\n')
  const bodyLog = path.join(dir, 'written-body')
  const pathLog = path.join(dir, 'written-path')
  const systemctlLog = path.join(dir, 'systemctl-log')
  const scriptFile = path.join(dir, 'probe.sh')
  fs.writeFileSync(scriptFile, `#!/usr/bin/env bash
set -u
write_file() { printf '%s\\n' "$1" >"$WRITE_PATH_LOG"; cat >"$WRITE_BODY_LOG"; }
install() { :; }
sed() { :; }
systemctl() {
  printf '%s\\n' "$*" >>"$SYSTEMCTL_LOG"
  if [[ "$FAIL" == "enable" && "$1" == "enable" ]]; then return 1; fi
  if [[ "$FAIL" == "restart" && "$1" == "restart" ]]; then return 1; fi
  return 0
}
${lanTime}
TIME_SERVER=10.0.0.5
LAN_SOURCES=/etc/chrony/sources.d/kiosk-lan.sources
FRAME_ENV_PATH="$FRAME_ENV_PATH"
t_lan_time
`)
  const result = spawnSync('bash', [scriptFile], {
    encoding: 'utf8',
    env: {
      ...process.env,
      FAIL: fail,
      WRITE_PATH_LOG: pathLog,
      WRITE_BODY_LOG: bodyLog,
      SYSTEMCTL_LOG: systemctlLog,
      FRAME_ENV_PATH: envFile,
    },
  })
  return {
    status: result.status,
    env: fs.readFileSync(envFile, 'utf8'),
    writtenPath: fs.existsSync(pathLog) ? fs.readFileSync(pathLog, 'utf8') : '',
    writtenBody: fs.existsSync(bodyLog) ? fs.readFileSync(bodyLog, 'utf8') : '',
    systemctl: fs.existsSync(systemctlLog) ? fs.readFileSync(systemctlLog, 'utf8') : '',
  }
}

describe('LAN time server installer', () => {
  it('has valid bash syntax', () => {
    execFileSync('bash', ['-n', path.join(process.cwd(), 'install-kiosk.sh')])
  })

  it('switches to the system clock only after chrony is enabled and started', () => {
    const result = runLanTime('')
    expect(result.status).toBe(0)
    expect(result.writtenPath).toContain('/etc/chrony/sources.d/kiosk-lan.sources')
    expect(result.writtenBody).toContain('server 10.0.0.5 iburst minpoll 4 maxpoll 6')
    expect(result.systemctl).toBe('enable chrony\nrestart chrony\n')
    expect(result.env).toContain('CANVAS_CLOCK_SOURCE=system\n')
  })

  it('fails without switching clock sources when chrony cannot be enabled', () => {
    const result = runLanTime('enable')
    expect(result.status).not.toBe(0)
    expect(result.env).not.toContain('CANVAS_CLOCK_SOURCE=')
  })

  it('fails without switching clock sources when chrony cannot be started', () => {
    const result = runLanTime('restart')
    expect(result.status).not.toBe(0)
    expect(result.env).not.toContain('CANVAS_CLOCK_SOURCE=')
  })

  it('comments pool, server and peer lines in conf.d and sources.d except kiosk-lan', () => {
    expect(lanTime).toContain('/etc/chrony/conf.d/*.conf /etc/chrony/sources.d/*.sources')
    expect(lanTime).toContain('$f != "$LAN_SOURCES"')
    expect(lanTime).toContain("sed -i -E 's/^([[:space:]]*)(pool|server|peer)([[:space:]])/\\1#\\2\\3/'")
    expect(lanTime).toContain('sourcedir /run/chrony-dhcp')
  })
})
