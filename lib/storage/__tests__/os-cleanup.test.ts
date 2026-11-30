import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  assertAllowedIds,
  clean,
  listCleaners,
  parsePreviewBytes,
  preview,
  resolveAllowlist,
} from '../os-cleanup'
import type { ExecFileFn } from '../os-cleanup'

describe('os cleanup adapter', () => {
  const originalBin = process.env.MURAL_BLEACHBIT_BIN

  beforeEach(() => {
    process.env.MURAL_BLEACHBIT_BIN = '/test/bleachbit'
  })

  afterEach(() => {
    if (originalBin === undefined) delete process.env.MURAL_BLEACHBIT_BIN
    else process.env.MURAL_BLEACHBIT_BIN = originalBin
  })

  it('lists and filters only allowlisted cleaner IDs', async () => {
    const exec: ExecFileFn = vi.fn(async () => ({
      stdout: 'apt.clean\napt.autoremove\nsystem.tmp\nsystem.memory\n',
      stderr: '',
    }))
    const available = await listCleaners(exec)
    expect(available).toContain('system.tmp')
    expect(resolveAllowlist(available)).toEqual([
      'apt.clean',
      'system.tmp',
      'thumbnails.cache',
    ].filter((id) => available.includes(id)))
  })

  it('parses human-sized preview output', () => {
    expect(parsePreviewBytes('Preview: apt cache 12.5MB\n')).toBe(13_107_200)
    expect(parsePreviewBytes('total 1.0GB\n')).toBe(1_073_741_824)
  })

  it('previews a single cleaner without writing', async () => {
    const exec: ExecFileFn = vi.fn(async (_file, args) => ({
      stdout: 'Preview: 2.0 MB\n',
      stderr: '',
    }))
    const result = await preview('apt.clean', exec)
    expect(result.bytes).toBe(2_097_152)
    expect(exec).toHaveBeenCalledWith('/test/bleachbit', ['--preview', 'apt.clean'])
  })

  it('refuses forbidden cleaner IDs before invoking BleachBit', async () => {
    const exec: ExecFileFn = vi.fn(async () => ({ stdout: '', stderr: '' }))
    expect(() => assertAllowedIds(['system.memory'])).toThrow(/not allowlisted/)
    await expect(clean(['system.memory'], exec)).rejects.toThrow(/not allowlisted/)
    expect(exec).not.toHaveBeenCalled()
  })

  it('cleans only allowlisted IDs', async () => {
    process.env.MURAL_BLEACHBIT_BIN = '/test/bleachbit'
    const exec: ExecFileFn = vi.fn(async () => ({ stdout: 'cleaned\n', stderr: '' }))
    const result = await clean(['apt.clean', 'system.tmp'], exec)
    expect(result.output).toContain('cleaned')
    expect(exec).toHaveBeenCalledWith('/test/bleachbit', ['--clean', 'apt.clean', 'system.tmp'])
  })
})
