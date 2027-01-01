export function displayLinkEndpoint(frameId: string, options?: { redirect?: boolean }): string {
  const params = new URLSearchParams({ frame: frameId })
  if (options?.redirect) params.set('redirect', '1')
  return `/api/frames/display-link?${params.toString()}`
}

export async function fetchFreshDisplayLink(frameId: string): Promise<string> {
  const response = await fetch(displayLinkEndpoint(frameId), {
    credentials: 'include',
    cache: 'no-store',
  })
  if (!response.ok) {
    throw new Error(`Could not create display link (HTTP ${response.status})`)
  }
  const body = (await response.json()) as { displayUrl?: string }
  if (!body.displayUrl) throw new Error('Display link response was empty')
  return body.displayUrl
}

export type CopyDisplayLinkResult =
  | { ok: true; url: string }
  | { ok: false; error: string; url: string | null }

/** Fetch a fresh display URL and copy it inside the user gesture where supported. */
export async function copyDisplayLink(frameId: string): Promise<CopyDisplayLinkResult> {
  const urlPromise = fetchFreshDisplayLink(frameId).then((fresh) =>
    new URL(fresh, window.location.origin).toString(),
  )
  try {
    if (typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard?.write === 'function') {
      const blobPromise = urlPromise.then((value) => new Blob([value], { type: 'text/plain' }))
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blobPromise })])
    } else {
      await navigator.clipboard.writeText(await urlPromise)
    }
    return { ok: true, url: await urlPromise }
  } catch {
    return { ok: false, error: 'Could not copy the frame URL', url: await urlPromise.catch(() => null) }
  }
}
