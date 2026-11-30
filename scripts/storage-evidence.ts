import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { seedStorageFixture } from '../tests/fixtures/storage'
import { buildStorageReport } from '../lib/storage/report'
import { buildGcPlan } from '../lib/storage/plan'
import { applyGc } from '../lib/storage/apply'

async function main() {
  const mode = process.argv[2] || 'after'
  const root = process.env.MURAL_EVIDENCE_ROOT || path.join(os.tmpdir(), `mural-storage-evidence-${mode}-${process.pid}`)
  await seedStorageFixture(root)

  process.env.MURAL_TEST_TOTAL_BYTES = String(8 * 1024 ** 3)
  process.env.MURAL_TEST_FREE_BYTES = '0'

  const before = await buildStorageReport()
  const plan = await buildGcPlan({ nowMs: Date.now() })
  const result = await applyGc({ plan, nowMs: Date.now() })
  const after = await buildStorageReport()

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
