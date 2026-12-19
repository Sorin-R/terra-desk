import { z } from 'zod'
import { metaId } from './meta.ts'
import { checkFacebookPage } from './facebook-page.ts'

// Meta normally returns IDs as strings. Never round a large numeric Facebook ID.
const graphId = z.union([metaId, z.number().int().positive().safe().transform(String)])
const details = z.object({
  app_id: graphId,
  is_valid: z.literal(true),
  type: z.string().optional(),
  profile_id: graphId.optional(),
  scopes: z.array(z.string()),
  granular_scopes: z
    .array(z.object({ scope: z.string(), target_ids: z.array(graphId).optional() }))
    .optional(),
})
const noMessaging =
  'The token does not grant pages_messaging for this Page. Generate a token for the intended Page in Messenger API Settings.'
const expired =
  'Meta says the Page token is invalid or expired. Generate a new Page access token in Messenger API Settings.'
const denied =
  'Meta could not verify the app credentials. Check the App secret in your Meta app → App settings → Basic and use a Page token from the same app.'

export async function checkMessengerToken(
  token: string,
  secret: string,
  request: typeof fetch = fetch,
  expectedId?: string,
  appId = process.env.MESSENGER_APP_ID,
) {
  // Retain the original Page lookup for installations without an app ID.
  if (!appId) return checkFacebookPage(token, secret, request, expectedId)
  if (!metaId.safeParse(appId).success || !/^[a-f0-9]{32}$/i.test(secret)) return { error: denied }
  const signal = AbortSignal.timeout(12000)
  try {
    // Request the read-only debug_token operation with the input token in the
    // form body. The app credential stays in the server-to-Meta auth header.
    const response = await request('https://graph.facebook.com/v27.0/debug_token?method=get', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + appId + '|' + secret },
      body: new URLSearchParams({ input_token: token }),
      redirect: 'error',
      cache: 'no-store',
      signal,
    })
    if (response.status === 429 || response.status >= 500)
      return { error: 'Meta token checks are temporarily unavailable. Try Check Page again later.' }
    const json: unknown = await response.json().catch(() => null)
    if (!response.ok || z.object({ error: z.object({}) }).safeParse(json).success)
      return { error: denied }
    if (z.object({ data: z.object({ is_valid: z.literal(false) }) }).safeParse(json).success)
      return { error: expired }
    const result = z.object({ data: details }).safeParse(json)
    if (!result.success)
      return {
        error: 'Meta returned incomplete token details. Check that you pasted a Page access token.',
      }
    const data = result.data.data
    if (data.app_id !== appId)
      return {
        error:
          'This token belongs to another Meta app. Generate a Page token from your Meta app.',
      }
    // profile_id is the Page ID for an impersonated Page token. user_id is the operator.
    if (!data.profile_id || (data.type !== undefined && data.type.toUpperCase() !== 'PAGE'))
      return {
        error:
          'Choose the Page access token from Messenger API Settings. A personal or app token cannot connect a Page.',
      }
    const id = data.profile_id
    if (expectedId && expectedId !== id)
      return {
        error: 'The token and Page ID do not match. Copy both from the same Facebook Page row.',
      }
    const grants = data.granular_scopes?.filter((g) => g.scope === 'pages_messaging') ?? []
    if (
      !data.scopes.includes('pages_messaging') ||
      (grants.length &&
        !grants.some((g) => g.target_ids === undefined || g.target_ids.includes(id)))
    )
      return { error: noMessaging }
    return { id, name: '', messagingVerified: true as const }
  } catch {
    return {
      error: signal.aborted
        ? 'Meta token verification timed out. Try again.'
        : 'Could not reach Meta to verify this token. Check your internet connection.',
    }
  }
}
