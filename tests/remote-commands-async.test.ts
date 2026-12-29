import { beforeEach, describe, expect, it, vi } from 'vitest'

const cp = vi.hoisted(() => ({
  execFile: vi.fn(),
  execFileSync: vi.fn(),
}))

vi.mock('node:child_process', () => ({
  execFile: cp.execFile,
  execFileSync: cp.execFileSync,
}))

import { executeRemoteCommand } from '@/lib/kiosk/remote-commands'

type ExecCallback = (err: (Error & { status?: number; code?: string | number }) | null, stdout?: string, stderr?: string) => void
type ExecCall = (cmd: string, args: string[], options: { encoding?: string; timeout?: number }, callback: ExecCallback) => void

beforeEach(() => {
  cp.execFile.mockReset()
  cp.execFileSync.mockReset()
})

describe('executeRemoteCommand default executor', () => {
  it('uses async execFile and resolves only after the child exits', async () => {
    const captured: { finish: () => void } = {
      finish: () => { throw new Error('exec callback was not captured') },
    }
    const impl: ExecCall = (_cmd, _args, _options, callback) => {
      captured.finish = () => callback(null, 'reloaded', '')
    }
    cp.execFile.mockImplementation(impl)

    const pending = executeRemoteCommand({ id: '1', action: 'display_reload' }, { platform: 'linux' })
    expect(cp.execFile).toHaveBeenCalledWith(
      'pkill',
      ['-HUP', 'surf'],
      expect.objectContaining({ encoding: 'utf8', timeout: 15_000 }),
      expect.any(Function),
    )
    expect(cp.execFileSync).not.toHaveBeenCalled()

    let settled = false
    void pending.then(() => { settled = true })
    await Promise.resolve()
    expect(settled).toBe(false)

    captured.finish()
    await expect(pending).resolves.toMatchObject({ ok: true, stdout: 'reloaded' })
  })

  it('maps a child error exit status and stderr from the callback', async () => {
    const impl: ExecCall = (_cmd, _args, _options, callback) => {
      const error = Object.assign(new Error('exit 2'), { status: 2 })
      callback(error, '', 'permission denied')
    }
    cp.execFile.mockImplementation(impl)

    await expect(
      executeRemoteCommand({ id: '2', action: 'display_reload' }, { platform: 'linux' }),
    ).resolves.toMatchObject({ ok: false, stderr: 'permission denied' })
    expect(cp.execFileSync).not.toHaveBeenCalled()
  })

  it('falls back to journalctl asynchronously when the helper rejects Fetch Logs', async () => {
    const impl: ExecCall = (cmd, _args, _options, callback) => {
      if (cmd === 'sudo') {
        callback(Object.assign(new Error('helper missing'), { status: 1 }), '', 'not allowed')
      } else {
        callback(null, 'line one\nline two', '')
      }
    }
    cp.execFile.mockImplementation(impl)

    const result = await executeRemoteCommand(
      { id: '3', action: 'fetch_logs', payload: { lines: 20 } },
      { platform: 'linux' },
    )
    expect(result).toMatchObject({ ok: true, stdout: 'line one\nline two' })
    expect(cp.execFile).toHaveBeenNthCalledWith(
      1,
      'sudo',
      ['-n', '/usr/local/bin/dscos-remote-action', 'logs', '20'],
      expect.objectContaining({ timeout: 20_000 }),
      expect.any(Function),
    )
    expect(cp.execFile).toHaveBeenNthCalledWith(
      2,
      'journalctl',
      ['-u', 'dscos', '-n', '20', '--no-pager'],
      expect.any(Object),
      expect.any(Function),
    )
    expect(cp.execFileSync).not.toHaveBeenCalled()
  })

  it('awaits async injected executors', async () => {
    const execFile = vi.fn(async () => {
      await Promise.resolve()
      return { status: 0, stdout: 'privileged ok', stderr: '' }
    })
    const result = await executeRemoteCommand(
      { id: '4', action: 'app_restart' },
      { platform: 'linux', execFile },
    )
    expect(execFile).toHaveBeenCalledWith(
      'sudo',
      ['-n', '/usr/local/bin/dscos-remote-action', 'app-restart'],
      20_000,
    )
    expect(result).toMatchObject({ ok: true, stdout: 'privileged ok' })
  })
})
