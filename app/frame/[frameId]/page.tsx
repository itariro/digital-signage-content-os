import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { readStore } from '@/lib/store'
import { FrameDisplay } from '@/components/frame/frame-display'
import { isLibraryFrame } from '@/lib/canvas/library'
import { verifyDisplayPageAccess } from '@/lib/display-auth'
import { recordDisplayPresence } from '@/lib/display-presence'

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
  searchParams?: Promise<{ key?: string | string[]; token?: string | string[] }>
}) {
  const { frameId } = await params
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(frameId) || isLibraryFrame(frameId)) notFound()
  const query = searchParams ? await searchParams : {}
  const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)
  const rawKey = first(query.key) ?? first(query.token)
  if (!(await verifyDisplayPageAccess(frameId, rawKey))) notFound()
  const store = await readStore(frameId)
  if (!store) notFound()
  await recordDisplayPresence(frameId).catch(() => {})
  return <FrameDisplay initialStore={store} frameId={frameId} displayKey={rawKey} />
}
