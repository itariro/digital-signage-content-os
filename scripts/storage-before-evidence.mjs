import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

function duKiB(target) {
  if (!fs.existsSync(target)) return 0
  const out = execFileSync('du', ['-sk', target], { encoding: 'utf8' })
  return Number(out.split(/\s+/)[0] || 0)
}

const version = JSON.parse(fs.readFileSync('package.json', 'utf8')).version
const evidenceDir = 'docs/evidence/storage'
const outDir = path.join(evidenceDir, 'release-before')
fs.mkdirSync(evidenceDir, { recursive: true })
execFileSync('pnpm', ['release:package', version, '--out', outDir], { stdio: 'inherit' })
const archive = `dscos-${version}.tar.gz`
if (!fs.existsSync(path.join(outDir, archive))) throw new Error(`missing release archive for ${version}`)
const archivePath = archive ? path.join(outDir, archive) : ''
const entries = execFileSync('tar', ['-tzf', archivePath], { encoding: 'utf8' })
  .split('\n')
  .map((line) => line.replace(/^\.\//, '').replace(/\/$/, ''))
  .filter(Boolean)

const evidence = {
  capturedAt: new Date().toISOString(),
  version,
  workingTreeNextBytes: duKiB('.next') * 1024,
  nodeModulesBytes: duKiB('node_modules') * 1024,
  releaseArchiveBytes: archivePath ? fs.statSync(archivePath).size : 0,
  releaseArchiveEntries: entries.length,
  releaseArchivePath: archivePath,
  developmentOnlyEntries: entries.filter((entry) =>
    entry.startsWith('docs/') || entry.startsWith('tests/') || entry.includes('/__tests__/') || entry.endsWith('.map'),
  ),
}

fs.rmSync(outDir, { recursive: true, force: true })
fs.writeFileSync(path.join(evidenceDir, 'before.json'), JSON.stringify(evidence, null, 2) + '\n')
process.stdout.write(JSON.stringify(evidence, null, 2) + '\n')
