'use client'

import useSWR from 'swr'
import { fetchFrameStore, frameStoreUrl } from '@/lib/frame-store'
import type { FrameStore, LayoutSettings, WeatherData } from '@/lib/types'

const fetcher = async (url: string, { signal }: { signal?: AbortSignal } = {}) => {
  const res = await fetch(url, { signal, credentials: 'include' })
  if (!res.ok) throw new Error('Request failed')
  return res.json()
}

const storeFetcher = (url: string, { signal }: { signal?: AbortSignal } = {}) => fetchFrameStore(url, { signal })

type MutationResult = { store: FrameStore; id?: string }

export function useFrameStore(
  fallbackData: FrameStore,
  frameId?: string,
  options?: { refreshInterval?: number },
) {
  const url = frameStoreUrl(frameId)
  const { data, mutate } = useSWR<FrameStore>(url, storeFetcher, {
    fallbackData,
    revalidateOnFocus: false,
    ...(options?.refreshInterval ? { refreshInterval: options.refreshInterval } : {}),
  })

  async function call(url: string, method: string, body?: unknown): Promise<MutationResult> {
    const framedUrl = frameId ? `${url}${url.includes('?') ? '&' : '?'}frame=${encodeURIComponent(frameId)}` : url
    const res = await fetch(framedUrl, {
      method,
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(json.error ?? 'Something went wrong')
    await mutate(json.store, { revalidate: false })
    return json as MutationResult
  }

  return { store: data ?? fallbackData, call }
}

export function useWeather(settings: Pick<LayoutSettings, 'lat' | 'lon' | 'units'>) {
  const key = `/api/weather?lat=${settings.lat}&lon=${settings.lon}&units=${settings.units}`
  const { data } = useSWR<WeatherData>(key, fetcher, {
    refreshInterval: 15 * 60 * 1000,
    revalidateOnFocus: false,
    keepPreviousData: true,
  })
  return data ?? null
}

export type ArtworkResult = { id: string; title: string; subtitle: string; year: string; thumb: string; image: string; genre?: string; description?: string; director?: string; rating?: string }

export type PortraitResult = { id: string; name: string; subtitle: string; thumb: string; image: string }

function canonicalQuery(query: string) {
  const trimmed = query.trim()
  if (!trimmed.startsWith('[')) return trimmed
  try {
    const parsed = JSON.parse(trimmed)
    return JSON.stringify(parsed)
  } catch {
    return trimmed
  }
}

export function useArtworkSearch(theme: string, query: string, page: number) {
  const canonical = canonicalQuery(query)
  const { data, error, isLoading, isValidating } = useSWR<{ results: ArtworkResult[]; hasMore: boolean; partialFailures?: string[]; queryId: string }>(
    canonical.length >= 2 ? `/api/artwork?theme=${theme}&q=${encodeURIComponent(canonical)}&page=${page}` : null,
    fetcher,
    { revalidateOnFocus: false, dedupingInterval: 60_000, keepPreviousData: false },
  )
  return { results: data?.results ?? [], hasMore: data?.hasMore ?? false, partialFailures: data?.partialFailures ?? [], error: Boolean(error), isLoading: isLoading || isValidating }
}

export function usePortraitSearch(query: string) {
  const trimmed = query.trim()
  const { data, error, isLoading, isValidating } = useSWR<{ results: PortraitResult[]; queryId: string }>(
    trimmed.length >= 2 ? `/api/portrait?q=${encodeURIComponent(trimmed)}` : null,
    fetcher,
    { revalidateOnFocus: false, dedupingInterval: 60_000, keepPreviousData: false },
  )
  return { results: data?.results ?? [], error: Boolean(error), isLoading: isLoading || isValidating }
}

export function useGeocode(query: string) {
  const trimmed = query.trim()
  const { data, isLoading } = useSWR<{ results: { id: number; name: string; lat: number; lon: number }[] }>(
    trimmed.length >= 2 ? `/api/geocode?q=${encodeURIComponent(trimmed)}` : null,
    fetcher,
    { revalidateOnFocus: false, dedupingInterval: 60_000 },
  )
  return { results: data?.results ?? [], isLoading }
}
