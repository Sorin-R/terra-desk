const storage = 'desk.activeBusiness'
export const activeBusiness = sessionStorage.getItem(storage) || 'main'
export const primaryBusiness = activeBusiness === 'main'

export function switchBusiness(id: string) {
  if (id === activeBusiness) return
  sessionStorage.setItem(storage, id)
  // Recreate the query cache and clear drafts, credentials and preview tokens.
  location.reload()
}
window.addEventListener('pageshow', (e) => {
  if (e.persisted && (sessionStorage.getItem(storage) || 'main') !== activeBusiness)
    location.reload()
})
export let trial = false
export let live = false
export let preparing = false
export let connectionsPaused = false
export async function businessFetch(path: string, options?: RequestInit) {
  if (!path.startsWith('/v1/')) throw Error('Expected a local dashboard request')
  const headers = new Headers(options?.headers)
  headers.set('X-Desk-Business', activeBusiness)
  const response = await fetch(path, { ...options, headers })
  if (path === '/v1/cases' && (response.ok || response.status === 401)) {
    trial = response.headers.get('X-Desk-Trial') === '1'
    live = response.headers.get('X-Desk-Stage') === 'live'
    preparing = response.headers.get('X-Desk-Stage') === 'prepare'
    connectionsPaused = trial || preparing
  }
  return response
}
