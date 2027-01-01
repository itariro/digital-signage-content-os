import { auth } from '@clerk/nextjs/server'
import type { OrganizationCustomRoleKey } from '@clerk/shared/types'
import { readStore } from '@/lib/store'
import { ConsoleApp } from '@/components/editor/console-app'
import { Editor } from '@/components/editor/editor'
import { editorEntry, toConsoleView } from '@/lib/console/view'
import { FrameAdminGate } from '@/components/frame-admin-gate'
import { Hero } from '@/components/landing/hero'
import { canManageFrames as canManageFramesForUser } from '@/lib/console/access'

const hasClerk = Boolean(process.env.CLERK_SECRET_KEY && process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY)

export const dynamic = 'force-dynamic'

export default async function Page({ searchParams }: { searchParams: Promise<{ frame?: string; panel?: string }> }) {
  // Mirrors requireAdmin's dev-open gate: without Clerk, the admin APIs are
  // reachable locally when no token is configured, so the console UI needs to
  // match. Production without Clerk still fails closed.
  const devOpenAdmin = !hasClerk && process.env.NODE_ENV !== 'production' && !process.env.CONSOLE_ADMIN_TOKEN
  let canManageFrames = devOpenAdmin
  if (hasClerk) {
    const { userId, has } = await auth()
    if (!userId) {
      return <Hero />
    }
    const role = process.env.CONSOLE_ADMIN_ROLE
    canManageFrames = canManageFramesForUser({
      signedIn: Boolean(userId),
      roleConfigured: Boolean(role),
      hasRole: role ? has({ role: role as OrganizationCustomRoleKey }) : false,
    })
  }
  const { frame, panel } = await searchParams
  const view = toConsoleView(frame, panel)
  const { frameId } = view
  const store = await readStore(frameId)
  if (!store) return <main className="flex h-screen items-center justify-center bg-background"><p className="text-muted-foreground">Store not found.</p></main>
  return (
    <FrameAdminGate enabled={Boolean(process.env.KIOSK_MGMT_PORT)}>
      {process.env.INSTANCE_ID ? (
        <Editor
          initialStore={store}
          frameId={frameId}
          singleFrame
          canManageFrames={canManageFrames}
          clerkEnabled={hasClerk}
          {...editorEntry(view, canManageFrames)}
        />
      ) : (
        <ConsoleApp initialStore={store} initialView={view} canManageFrames={canManageFrames} clerkEnabled={hasClerk} />
      )}
    </FrameAdminGate>
  )
}
