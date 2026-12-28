import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/kiosk/updater', () => ({
  readInstallerVersion: () => '2.0',
  readUpdateState: () => ({ installedVersion: '0.10.0', lastBackup: null }),
}))

describe('collectFrameTelemetry', () => {
  it('keeps the installed version separate from the remote release result', async () => {
    const { collectFrameTelemetry } = await import('@/lib/kiosk/telemetry')

    const telemetry = await collectFrameTelemetry()

    expect(telemetry.installerVersion).toBe('2.0')
    expect(telemetry.latestVersion).toBeNull()
    expect(telemetry.updateAvailable).toBe(false)
  })
})
