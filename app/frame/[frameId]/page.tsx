import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { readStore } from '@/lib/store'
import { FrameDisplay } from '@/components/frame/frame-display'
import { isLibraryFrame } from '@/lib/canvas/library'
import {
  displaySessionCookieName,
  displaySetupFromQuery,
  verifyDisplayPageAccess,
} from '@/lib/display-auth'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Frame display',
  robots: { index: false, follow: false },
}

export default async function FramePage({
  params,
  searchParams,
}: {
  params: Promise<{ frameId: string }>
  searchParams?: Promise<{ setup?: string | string[]; key?: string | string[]; token?: string | string[] }>
}) {
  const { frameId } = await params
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(frameId) || isLibraryFrame(frameId)) notFound()
  const query = searchParams ? await searchParams : {}
  const setup = displaySetupFromQuery(query)
  if (setup) {
    redirect(`/api/display/session?frame=${encodeURIComponent(frameId)}&setup=${encodeURIComponent(setup)}`)
  }
  const cookieStore = await cookies()
  const session = cookieStore.get(displaySessionCookieName(frameId))?.value ?? null
  if (!(await verifyDisplayPageAccess(frameId, session))) notFound()
  const store = await readStore(frameId)
  if (!store) notFound()
  return <FrameDisplay initialStore={store} frameId={frameId} />
}
