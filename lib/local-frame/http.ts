import { NextResponse } from 'next/server'

export function requireLocalFrame(): NextResponse | null {
  if (!process.env.INSTANCE_ID) {
    return NextResponse.json({ error: 'not_found' }, { status: 404 })
  }
  return null
}
