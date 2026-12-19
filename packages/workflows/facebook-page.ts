import { createHmac } from 'node:crypto'
import { z } from 'zod'
import { metaId } from './meta.ts'

const identity = z.object({ id: metaId, name: z.string().trim().min(1) })
const failure = z.object({
  error: z.object({
    code: z.number().int().positive().optional(),
    error_subcode: z.number().int().nonnegative().optional(),
    is_transient: z.boolean().optional(),
    message: z.string().optional(),
  }),
})
type Result =
  z.infer<typeof identity> | { id: string; name: string; matchedOnly: true } | { error: string }
const userProfile = /node type[^a-z0-9]*user\b/i
const proofError = /appsecret[_ ]?proof|app secret proof/i
const mismatch =
  'The token belongs to a different ID. Copy the Page ID and token from the same Facebook Page row.'
const matchHint =
  'Enter the numeric Facebook Page ID shown under the Page name in Generate access tokens, then click Check Page again.'
const generate =
  'In your Meta app, open Messenger API Settings → Generate access tokens. Generate a Page token for your Facebook Page and paste it into Page access token.'
const noPage = 'Meta did not return a verifiable Facebook Page. ' + generate

// Never forward provider messages, which can contain the submitted token or request URL.
function explain(status: number, err: z.infer<typeof failure>['error']) {
  const { code, error_subcode: sub, message = '' } = err
  const tag = code ? 'Meta ' + code + (sub ? ' / ' + sub : '') + ' · ' : ''
  if (proofError.test(message))
    return (
      tag +
      'The app secret and Page token could not be verified together. Copy the App secret from your Meta app → App settings → Basic → Show. Use a Page token generated in that same app.'
    )
  if (code === 190 || code === 102 || status === 401)
    return (
      tag +
      (sub === 463
        ? 'The Page token expired or was revoked. '
        : 'Meta rejected the access token. ') +
      generate
    )
  if (status === 429 || [4, 17, 32, 613].includes(code ?? 0))
    return tag + 'Meta has temporarily limited requests. Wait a few minutes before checking again.'
  if (status >= 500 || err.is_transient || code === 1 || code === 2)
    return tag + 'Meta is temporarily unavailable. Try Check Page again later.'
  if (code === 100 && userProfile.test(message))
    return tag + 'This token identifies a personal Facebook profile. ' + generate
  if (code === 10 || (code && code >= 200 && code < 300) || status === 403)
    return (
      tag +
      'Meta denied access to the Page. In Messenger API Settings, check that the correct Page is connected and your Facebook account can manage it. Then generate a fresh Page token.'
    )
  if (code === 100 && /pages_read_engagement/i.test(message))
    return (
      tag +
      'Meta requires pages_read_engagement to read the Page. Check this permission in your Meta app → Messenger → Permissions and features.'
    )
  if (code === 100 && /pages_show_list/i.test(message))
    return (
      tag +
      'Meta requires pages_show_list. Check this permission under Messenger → Permissions and features.'
    )
  if (code === 100 && /unsupported get request|cannot be loaded/i.test(message))
    return (
      tag +
      'Meta cannot load this account. Check the Page is connected to your Meta app under Messenger API Settings.'
    )
  if (code === 100) return tag + noPage
  return (
    tag +
    'Meta could not complete the Page lookup (HTTP ' +
    status +
    '). Check the connected Page in Messenger API Settings.'
  )
}

export async function checkFacebookPage(
  token: string,
  appSecret: string,
  request: typeof fetch = fetch,
  expectedId?: string,
): Promise<Result> {
  const proof = appSecret ? createHmac('sha256', appSecret).update(token).digest('hex') : ''
  const signal = AbortSignal.timeout(12000)
  let previousId: string | undefined
  try {
    const query = async (fields: string) => {
      const url =
        'https://graph.facebook.com/v27.0/me?fields=' +
        fields +
        (proof ? '&appsecret_proof=' + proof : '')
      const res = await request(url, {
        headers: { Authorization: 'Bearer ' + token },
        redirect: 'error',
        signal,
      })
      const json: unknown = await res.json().catch(() => null)
      const err = failure.safeParse(json).data?.error
      return { res, json, err }
    }
    // A user-supplied ID is never a lookup target. Only the token's own /me ID may match.
    const matchId = async (): Promise<Result> => {
      if (!expectedId || !metaId.safeParse(expectedId).success) return { error: matchHint }
      const { res, json, err } = await query('id')
      if (!res.ok || err) return { error: explain(res.status, err ?? {}) }
      const id = z.object({ id: metaId }).safeParse(json).data?.id
      if (!id || id !== expectedId) return { error: mismatch }
      return { id, name: '', matchedOnly: true }
    }
    for (const field of ['category', 'is_published'] as const) {
      const { res, json, err } = await query('id,name,' + field)
      if (!res.ok || err) {
        const message = err?.message ?? ''
        if (
          res.status === 400 &&
          err?.code === 100 &&
          !userProfile.test(message) &&
          !proofError.test(message) &&
          !err.is_transient
        ) {
          if (expectedId) return await matchId()
          if (field === 'category' && /category/i.test(message)) continue
          return { error: 'Meta 100 · ' + matchHint }
        }
        return { error: explain(res.status, err ?? {}) }
      }
      const page = identity.safeParse(json).data
      if (!page || (previousId && page.id !== previousId)) return { error: noPage }
      if (expectedId && page.id !== expectedId) return { error: mismatch }
      previousId = page.id
      const hasField =
        field === 'category'
          ? z.object({ category: z.string().trim().min(1) })
          : z.object({ is_published: z.boolean() })
      if (hasField.safeParse(json).success) return page
    }
    return await matchId()
  } catch {
    return {
      error: signal.aborted
        ? 'The Page check timed out. Try Check Page again.'
        : 'The dashboard could not reach Meta. Check the internet connection and retry.',
    }
  }
}
