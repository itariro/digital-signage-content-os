import fs from 'node:fs'

/**
 * Fill in storage settings from the frame's environment file. Only keys the
 * caller has not set are filled, so an explicit override always wins.
 */
export function loadInstalledEnvironment(
  env: Record<string, string | undefined> = process.env,
  envFilePath = '/etc/dscos/frame.env',
): void {
  let text = ''
  try {
    text = fs.readFileSync(envFilePath, 'utf8')
  } catch {
    text = ''
  }

  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const separator = trimmed.indexOf('=')
    if (separator <= 0) continue
    const key = trimmed.slice(0, separator).trim()
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue
    let value = trimmed.slice(separator + 1).trim()
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1)
    }
    if (env[key] === undefined) env[key] = value
  }

  if (env.FRAME_DATA_DIR === undefined) env.FRAME_DATA_DIR = '/var/lib/dscos/data'
}
