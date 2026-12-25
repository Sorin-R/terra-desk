import { QueryClient } from '@tanstack/react-query'
import { businessFetch } from './business.ts'
import type { Directory } from '../../packages/contracts/accounts.ts'
import type { Look } from './theme.ts'

export const client = new QueryClient()

// Start the same query used by useDirectory while the dashboard chunk is in flight.
export const directoryQuery = {
  queryKey: ['desk', 'agent', 'accounts'],
  queryFn: async (): Promise<Directory> => {
    const response = await businessFetch('/v1/agent/accounts', { cache: 'no-store' })
    if (!response.ok) throw Error('Directory unavailable')
    return response.json()
  },
  retry: false,
}
export function loadDirectory() {
  return client.fetchQuery(directoryQuery)
}

// Reuse the decode started before React loaded, then release the local image reference.
let pending: { photo: string; result: Promise<Look> } | undefined
export function warmWallpaper(look: Look) {
  const result = decodeWallpaper(look)
  if (look.photo) pending = { photo: look.photo, result }
  return result
}

export function releaseWallpaper() {
  pending = undefined
}

export function prepareWallpaper(look: Look) {
  const cached = pending
  pending = undefined
  return cached && cached.photo === look.photo ? cached.result : decodeWallpaper(look)
}

async function decodeWallpaper(look: Look): Promise<Look> {
  if (look.background !== 'Photo' || !look.photo) return look
  const image = new Image()
  image.src = look.photo
  try {
    await image.decode()
    return look
  } catch {
    return { mode: look.mode, tint: look.tint, background: 'Plain' }
  }
}
