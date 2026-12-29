import { NextResponse } from 'next/server'
import { adminAuthEnabled, requestHasAdmin } from '@/lib/frame-admin'
import { isLocalDevBypass } from '@/lib/frame-gate'
import type { InstanceCommandRecord } from '@/lib/console/telemetry-types'

export function requireLocalFrame(): NextResponse | null {
  if (!process.env.INSTANCE_ID) {
    return NextResponse.json({ error: 'not_found' }, { status: 404 })
  }
  return null
}

function requestHostAndPath(request: Request): { host: string; path: string } {
  let host = request.headers.get('host') ?? ''
  let path = ''
  try {
    const url = new URL(request.url)
    if (!host) host = url.host
    path = url.pathname
  } catch {
    // Malformed URL only matters for the local-dev bypass path check.
  }
  return { host, path }
}

// Mutating local routes stay behind the frame-admin session even when the
// management-port proxy gate is inert (KIOSK_MGMT_PORT unset). Mirrors the
// gate's no-admin local-dev bypass so tests and dev checkouts still work.
export async function requireLocalFrameAdmin(request: Request): Promise<NextResponse | null> {
  const denied = requireLocalFrame()
  if (denied) return denied
  if (adminAuthEnabled()) {
    if (await requestHasAdmin(request.headers)) return null
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  const adminConfigured = Boolean(process.env.FRAME_ADMIN_HASH) || Boolean(process.env.FRAME_ADMIN_SECRET)
  const { host, path } = requestHostAndPath(request)
  if (!adminConfigured && isLocalDevBypass({ host, method: request.method, path })) return null
  return NextResponse.json(
    { error: 'admin_password_not_configured', hint: 'run: sudo kiosk-ctl password <secret>' },
    { status: 401 },
  )
}

export async function localRequestHasAdmin(headers: Headers): Promise<boolean> {
  return adminAuthEnabled() && await requestHasAdmin(headers)
}

// Command results can carry captured journal output (Fetch Logs). Only a
// verified admin session may see stdout/stderr; reads without one keep the
// summary and metadata.
export function redactCommandLogs(commands: InstanceCommandRecord[]): InstanceCommandRecord[] {
  return commands.map((command) => {
    if (!command.result) return command
    const { stdout: _stdout, stderr: _stderr, ...result } = command.result
    return { ...command, result }
  })
}
