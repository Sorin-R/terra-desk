import { z } from 'zod'
import { metaId } from './meta.ts'

const username = z.string().regex(/^[a-z0-9_.]{1,30}$/i)
const directProfile = z.object({ user_id: metaId, username })
const assigned = z.object({
  data: z.array(z.object({ id: metaId, username: username.optional() })),
  paging: z.object({ next: z.string().optional() }).optional(),
})
const failure = z.object({ error: z.object({ code: z.number().optional() }) })
const mismatch =
  'The Instagram ID does not match this token. Check the selected professional account.'
export async function instagramAccount(
  token: string,
  mode: 'direct' | 'unified',
  expectedId?: string,
  request: typeof fetch = fetch,
): Promise<{ id: string; username: string } | { error: string }> {
  const signal = AbortSignal.timeout(12000)
  const unified = mode === 'unified'
  try {
    // Under Unified Login /me identifies a system user. Only an assigned IG account may receive DMs.
    const url = unified
      ? 'https://graph.facebook.com/v27.0/me/assigned_instagram_accounts?fields=id,username&limit=100'
      : 'https://graph.instagram.com/v27.0/me?fields=user_id,username'
    const response = await request(url, {
      headers: { Authorization: 'Bearer ' + token },
      cache: 'no-store',
      redirect: 'error',
      signal,
    })
    const body: unknown = await response.json().catch(() => null)
    const error = failure.safeParse(body).data?.error
    if (response.status === 429 || response.status >= 500 || error?.code === 4)
      return { error: 'Instagram is temporarily unavailable. Try again later.' }
    if (response.status === 401 || error?.code === 190)
      return {
        error:
          'Meta rejected this token. Check the login method and use the token from the corresponding Instagram setup screen.',
      }
    if (!response.ok || error)
      return {
        error: unified
          ? 'Meta could not list the assigned Instagram accounts. Check the Unified Login token and instagram_basic permission.'
          : 'Instagram denied the account lookup. Check the Instagram login method and instagram_business_basic permission.',
      }
    if (unified) {
      const result = assigned.safeParse(body).data
      if (!result?.data.length)
        return {
          error:
            'Meta returned no assigned Instagram accounts. Check Add account and accept the tester invitation.',
        }
      if (!expectedId && (result.data.length !== 1 || result.paging?.next))
        return {
          error:
            'Several accounts are available. Enter the intended Instagram professional account ID and check again.',
        }
      const account = expectedId ? result.data.find((a) => a.id === expectedId) : result.data[0]
      if (!account) return { error: mismatch }
      if (!account.username)
        return {
          error: 'The assigned Instagram account has no readable username. Check instagram_basic.',
        }
      return { id: account.id, username: account.username }
    }
    // For Instagram Login webhook entry.id corresponds to user_id, not the other returned id.
    const account = directProfile.safeParse(body).data
    if (!account)
      return {
        error:
          'Instagram did not return a professional account ID and username. Nothing was saved.',
      }
    if (expectedId && expectedId !== account.user_id) return { error: mismatch }
    return { id: account.user_id, username: account.username }
  } catch {
    return {
      error: signal.aborted
        ? 'The Instagram account check timed out. Try again.'
        : 'Unable to reach Instagram. Check the connection and try again.',
    }
  }
}
