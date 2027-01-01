import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { readStore } from '@/lib/store'
import { FrameDisplay } from '@/components/frame/frame-display'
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

export default async function FrameHomePage({
  searchParams,
}: {
  searchParams?: Promise<{ setup?: string | string[]; key?: string | string[]; token?: string | string[] }>
}) {
  const query = searchParams ? await searchParams : {}
  const setup = displaySetupFromQuery(query)
  if (setup) {
    redirect(`/api/display/session?frame=home&setup=${encodeURIComponent(setup)}`)
  }
  const cookieStore = await cookies()
  const session = cookieStore.get(displaySessionCookieName('home'))?.value ?? null
  if (!(await verifyDisplayPageAccess('home', session))) notFound()
  const store = await readStore('home')
  if (!store) {
    return <main className="flex h-screen items-center justify-center bg-background"><p className="text-muted-foreground">Frame store not found.</p></main>
  }
  return <FrameDisplay initialStore={store} frameId="home" />
}
