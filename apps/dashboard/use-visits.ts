import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
export function useVisits<T, Result = { id?: string; text?: string; bytes?: string }>(
  path: string,
  business: string,
) {
  const [busy, wait] = useState(false),
    [error, fail] = useState(''),
    [status, tell] = useState('')
  const request = async (body?: object) => {
    const res = await fetch(path, {
      method: body ? 'POST' : 'GET',
      cache: 'no-store',
      headers: { 'x-desk-business': business, 'x-desk': '1', 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    const result = await res.json()
    if (!res.ok) throw Error(result.error || 'Refresh and try again.')
    return result
  }
  const q = useQuery<T>({
    queryKey: ['desk', path, business],
    queryFn: () => request(),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  })
  const run = async (body: object, success = 'Saved.', refresh = true) => {
    if (busy) return
    fail('')
    tell('')
    wait(true)
    try {
      const result = await request(body)
      if (refresh) await q.refetch()
      tell(success)
      return result as Result
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return {
    data: q.isError ? undefined : q.data,
    busy,
    error: q.error?.message || error,
    status,
    run,
    tell,
    fail,
    refresh: () => {
      fail('')
      tell('')
      void q.refetch()
    },
  }
}
export const field = (f: FormData, k: string) => String(f.get(k) ?? '').trim()
export type Run = ReturnType<typeof useVisits<unknown>>['run']
