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
