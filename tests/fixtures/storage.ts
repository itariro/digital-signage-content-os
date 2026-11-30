import fs from 'node:fs'
import path from 'node:path'

export interface StorageFixture {
  root: string
  dataDir: string
  updateRoot: string
  storageRoot: string
  appDir: string
  assetsDir: string
  canvasAssetsDir: string
  uploadsDir: string
  mediaDir: string
  nowMs: number
}

function write(pathname: string, contents: string) {
  fs.mkdirSync(path.dirname(pathname), { recursive: true })
  fs.writeFileSync(pathname, contents)
}

function setOld(pathname: string, days: number, nowMs: number) {
  if (!fs.existsSync(pathname)) return
  const stamp = new Date(nowMs - days * 24 * 60 * 60 * 1000)
  const walk = (target: string) => {
    const st = fs.lstatSync(target)
    fs.utimesSync(target, stamp, stamp)
    if (st.isDirectory()) {
      for (const name of fs.readdirSync(target)) walk(path.join(target, name))
    }
  }
  walk(pathname)
}

export async function seedStorageFixture(root: string, nowMs = Date.now()): Promise<StorageFixture> {
  fs.rmSync(root, { recursive: true, force: true })
  const dataDir = path.join(root, 'data')
  const updateRoot = path.join(root, 'updates')
  const storageRoot = path.join(root, 'storage')
  const appDir = path.join(root, 'app')
  const assetsDir = path.join(dataDir, 'assets')
  const canvasAssetsDir = path.join(dataDir, 'canvas-assets')
  const uploadsDir = path.join(dataDir, 'uploads')
  const mediaDir = path.join(dataDir, 'media')

  fs.mkdirSync(dataDir, { recursive: true })
  fs.mkdirSync(updateRoot, { recursive: true })
  fs.mkdirSync(storageRoot, { recursive: true })
  fs.mkdirSync(appDir, { recursive: true })

  const env = process.env as Record<string, string | undefined>
  env.FRAME_MODE = 'instance'
  delete env.DATABASE_URL
  env.FRAME_DATA_DIR = dataDir
  env.FRAME_DB_PATH = path.join(dataDir, 'frame.db')
  env.KIOSK_UPDATE_ROOT = updateRoot
  env.KIOSK_UPDATE_STATE = path.join(updateRoot, 'state.json')
  env.DSCOS_APP_DIR = appDir
  env.MURAL_STORAGE_ROOT = storageRoot
  env.MURAL_BLEACHBIT_BIN = path.join(root, 'bin', 'bleachbit')
  delete env.MURAL_TEST_TOTAL_BYTES
  delete env.MURAL_TEST_FREE_BYTES

  const { resetSqliteDb } = await import('../../lib/db/sqlite')
  resetSqliteDb()
  const { initInstance } = await import('../../lib/lifecycle')
  await initInstance()

  write(path.join(appDir, 'package.json'), JSON.stringify({ version: '1.0.0' }))
  write(path.join(appDir, 'lib', 'kiosk', 'cli.ts'), '// current cli\n')

  write(path.join(updateRoot, 'staging', '1.0.0', 'package.json'), JSON.stringify({ version: '1.0.0' }))
  write(path.join(updateRoot, 'staging', '0.9.0', 'package.json'), JSON.stringify({ version: '0.9.0' }))
  write(path.join(updateRoot, 'staging', 'old.tar.gz'), 'archive bytes'.repeat(100))
  setOld(path.join(updateRoot, 'staging', '0.9.0'), 20, nowMs)
  setOld(path.join(updateRoot, 'staging', 'old.tar.gz'), 20, nowMs)

  write(path.join(updateRoot, 'backup', '1.0.0', 'package.json'), JSON.stringify({ version: '1.0.0' }))
  write(path.join(updateRoot, 'backup', '0.9.0', 'package.json'), JSON.stringify({ version: '0.9.0' }))
  write(path.join(updateRoot, 'backup', '0.8.0', 'package.json'), JSON.stringify({ version: '0.8.0' }))
  write(
    path.join(updateRoot, 'state.json'),
    JSON.stringify({ lastBackup: path.join(updateRoot, 'backup', '1.0.0'), installedVersion: '1.0.0' }),
  )
  setOld(path.join(updateRoot, 'backup', '0.9.0'), 15, nowMs)
  setOld(path.join(updateRoot, 'backup', '0.8.0'), 30, nowMs)

  write(path.join(updateRoot, 'runtime-backup', 'newest', 'manifest.json'), '{}')
  write(path.join(updateRoot, 'runtime-backup', 'old', 'manifest.json'), '{}')
  write(path.join(updateRoot, 'runtime-backup', 'broken', 'manifest.json'), '{}')
  write(path.join(updateRoot, 'runtime-backup', 'broken', 'incomplete'), '')
  setOld(path.join(updateRoot, 'runtime-backup', 'newest'), 1, nowMs)
  setOld(path.join(updateRoot, 'runtime-backup', 'old'), 20, nowMs)
  setOld(path.join(updateRoot, 'runtime-backup', 'broken'), 40, nowMs)

  // initInstance may have written its own migration snapshot. Replace it with
  // a controlled set so retention assertions are deterministic.
  fs.rmSync(path.join(dataDir, 'backups'), { recursive: true, force: true })
  for (const name of ['frame-a.db', 'frame-b.db', 'frame-c.db', 'frame-d.db']) {
    write(path.join(dataDir, 'backups', name), name.repeat(200))
  }
  write(path.join(dataDir, 'backups', 'frame-a.db-wal'), 'wal')
  write(path.join(dataDir, 'backups', 'frame-a.db-shm'), 'shm')
  const backups = ['frame-a.db', 'frame-b.db', 'frame-c.db', 'frame-d.db']
  backups.forEach((name, index) => setOld(path.join(dataDir, 'backups', name), (3 - index) * 2, nowMs))
  setOld(path.join(dataDir, 'backups', 'frame-a.db-wal'), 6, nowMs)
  setOld(path.join(dataDir, 'backups', 'frame-a.db-shm'), 6, nowMs)

  write(path.join(assetsDir, 'aaaaaaaaaaaa.png'), 'registered asset')
  write(path.join(assetsDir, 'bbbbbbbbbbbb.png'), 'orphan asset')
  setOld(path.join(assetsDir, 'bbbbbbbbbbbb.png'), 40, nowMs)

  write(path.join(canvasAssetsDir, `${'c'.repeat(64)}.png`), 'referenced canvas')
  write(path.join(canvasAssetsDir, `${'d'.repeat(64)}.png`), 'orphan canvas')
  setOld(path.join(canvasAssetsDir, `${'d'.repeat(64)}.png`), 40, nowMs)

  write(path.join(uploadsDir, 'referenced.png'), 'referenced upload')
  write(path.join(uploadsDir, 'orphan.png'), 'orphan upload')
  setOld(path.join(uploadsDir, 'orphan.png'), 40, nowMs)

  write(path.join(mediaDir, 'referenced.png'), 'referenced media')
  write(path.join(mediaDir, 'orphan.png'), 'orphan media')
  setOld(path.join(mediaDir, 'orphan.png'), 40, nowMs)

  const { getSqliteRaw } = await import('../../lib/db/sqlite')
  const raw = getSqliteRaw() as any
  const created = nowMs - 60_000
  raw.prepare(
    `INSERT INTO frame_documents
      (id, identifier, name, data, created_at, updated_at, revision, resolution_width, resolution_height)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    'frame-1',
    'home',
    'Home',
    JSON.stringify({
      image: '/api/uploads/referenced.png',
      media: '/api/media/referenced.png',
      assetId: 'asset-1',
      canvas: `canvas-asset:${'c'.repeat(64)}`,
    }),
    created,
    created,
    1,
    1080,
    1920,
  )
  raw.prepare(
    `INSERT INTO assets
      (id, type, name, mime, size, hash, version, created_at, updated_at, ref_count, source)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run('asset-1', 'image', 'aaaaaaaaaaaa.png', 'image/png', 16, 'a'.repeat(64), 1, created, created, 1, 'local')
  raw.prepare(
    'INSERT INTO canvas_assets (hash, mime, size, created_at) VALUES (?, ?, ?, ?)',
  ).run('c'.repeat(64), 'image/png', 16, created)
  raw.prepare(
    `INSERT INTO display_history
      (frame_id, decision_id, rule_id, layout_id, shown_at, score)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run('frame-1', 'old-decision', null, 'layout-1', nowMs - 20 * 86_400_000, 1)
  raw.prepare(
    `INSERT INTO display_history
      (frame_id, decision_id, rule_id, layout_id, shown_at, score)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run('frame-1', 'recent-decision', null, 'layout-2', nowMs - 60_000, 1)
  raw.prepare(
    'INSERT INTO canvas_state (instance_id, revision, data, updated_at) VALUES (?, ?, ?, ?)',
  ).run(
    'instance-dead',
    1,
    JSON.stringify({ active: { releaseAt: nowMs - 86_400_000 }, pending: null, identify: null }),
    nowMs - 10 * 86_400_000,
  )
  raw.prepare(
    'INSERT INTO canvas_state (instance_id, revision, data, updated_at) VALUES (?, ?, ?, ?)',
  ).run(
    'instance-live',
    1,
    JSON.stringify({ active: { releaseAt: null }, pending: { revision: 9 }, identify: null }),
    nowMs - 60_000,
  )

  return {
    root,
    dataDir,
    updateRoot,
    storageRoot,
    appDir,
    assetsDir,
    canvasAssetsDir,
    uploadsDir,
    mediaDir,
    nowMs,
  }
}
