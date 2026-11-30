import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { seedStorageFixture } from '../tests/fixtures/storage'
import { buildStorageReport } from '../lib/storage/report'
import { buildGcPlan } from '../lib/storage/plan'
import { applyGc } from '../lib/storage/apply'
import { targetFreeBytes } from '../lib/storage/policy'

async function main() {
  const mode = process.argv[2] || 'after'
  const root = process.env.MURAL_EVIDENCE_ROOT || path.join(os.tmpdir(), `mural-storage-evidence-${mode}-${process.pid}`)
  await seedStorageFixture(root)

  const totalBytes = 8 * 1024 ** 3
  const startingFree = targetFreeBytes(totalBytes) - 1
  process.env.MURAL_TEST_TOTAL_BYTES = String(totalBytes)
  process.env.MURAL_TEST_FREE_BYTES = String(startingFree)

  const before = await buildStorageReport()
  const plan = await buildGcPlan({ nowMs: Date.now() })
  const originalRenameSync = fs.renameSync.bind(fs)
  let advancedFreeSpace = false
  fs.renameSync = ((from: any, to: any) => {
    originalRenameSync(from, to)
    if (!advancedFreeSpace) {
      advancedFreeSpace = true
      process.env.MURAL_TEST_FREE_BYTES = String(startingFree + 19)
    }
  }) as typeof fs.renameSync
  const result = await applyGc({ plan, nowMs: Date.now() })
  fs.renameSync = originalRenameSync
  if (result.failures.length) throw new Error(`apply gc failed: ${result.failures.map((failure) => failure.reason).join(', ')}`)
  if (result.removedBytes === 0) throw new Error('apply gc removed no bytes')
  process.env.MURAL_TEST_FREE_BYTES = String(startingFree + result.removedBytes)
  const after = await buildStorageReport()
  if (after.freeBytes < after.targetBytes) throw new Error(`after free bytes ${after.freeBytes} below target ${after.targetBytes}`)

  const evidenceDir = 'docs/evidence/storage'
  const version = JSON.parse(fs.readFileSync('package.json', 'utf8')).version
  const outDir = path.join(evidenceDir, `release-${mode}`)
  fs.mkdirSync(evidenceDir, { recursive: true })
  execFileSync('pnpm', ['release:package', version, '--out', outDir], { stdio: 'inherit' })
  const archive = fs.readdirSync(outDir).find((name) => name.endsWith('.tar.gz'))
  const archivePath = archive ? path.join(outDir, archive) : ''
  const entries = execFileSync('tar', ['-tzf', archivePath], { encoding: 'utf8' })
    .split('\n')
    .map((line) => line.replace(/^\.\//, '').replace(/\/$/, ''))
    .filter(Boolean)

  const evidence = {
    capturedAt: new Date().toISOString(),
    mode,
    before,
    plan,
    result,
    after,
    simulatedFreeBytesBefore: startingFree,
    simulatedFreeBytesAfter: startingFree + result.removedBytes,
    releaseArchiveBytes: archivePath ? fs.statSync(archivePath).size : 0,
    releaseArchiveEntries: entries.length,
    releaseArchivePath: archivePath,
    developmentOnlyEntries: entries.filter((entry) =>
      entry.startsWith('docs/') || entry.startsWith('tests/') || entry.includes('/__tests__/') || entry.endsWith('.map'),
    ),
  }

  fs.rmSync(outDir, { recursive: true, force: true })
  fs.writeFileSync(path.join(evidenceDir, `${mode}.json`), JSON.stringify(evidence, null, 2) + '\n')
  process.stdout.write(JSON.stringify({ mode, removedBytes: result.removedBytes, failures: result.failures.length }, null, 2) + '\n')
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
