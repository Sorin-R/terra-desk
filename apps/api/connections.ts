import { businessOf, connectionRoot } from './business.ts'
import { instagramAccount } from '../../packages/workflows/instagram-account.ts'
import type { FastifyInstance } from 'fastify'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import {
  connections,
  type Connection,
  type ConnectionState,
  type Preview,
} from '../../packages/contracts/connections.ts'
import {
  readSettings,
  serialize,
  writeSettings,
  toMeta,
  type Values,
} from '../../packages/workflows/connection-env.ts'
import { equal } from '../../packages/workflows/meta.ts'
import { checkMessengerToken } from '../../packages/workflows/messenger-token.ts'
import { hostingerIMAP } from '../../packages/workflows/hostinger-imap.ts'
import { hostingerTransport } from '../../packages/workflows/hostinger-smtp.ts'

async function checkMail(pass: string, ca: string) {
  const imap = hostingerIMAP(15000, pass, ca)
  imap.on('error', () => imap.close())
  try {
    await imap.connect()
  } finally {
    imap.close()
  }
  const smtp = hostingerTransport(pass, ca)
  try {
    await smtp.verify()
  } finally {
    smtp.close()
  }
}
const data = z.strictObject({
  revision: z.string().length(64),
  fields: z.record(z.string(), z.string().max(8192)),
})
const save = data.extend({
  instagramId: z
    .string()
    .regex(/^\d{1,32}$/)
    .optional(),
  proof: z.string().length(64),
  expires: z.number().int(),
  pageId: z
    .string()
    .regex(/^\d{1,32}$/)
    .optional(),
})
const formats: Record<string, RegExp> = {
  WHATSAPP_APP_SECRET: /^[a-f0-9]{32}$/i,
  META_APP_SECRET: /^[a-f0-9]{32}$/i,
  ANTHROPIC_API_KEY: /^sk-ant-[\w-]{24,}$/,
  OPENAI_API_KEY: /^sk-(?!ant-)[\w-]{16,}$/,
  TELEGRAM_BOT_TOKEN: /^\d+:[\w-]{16,}$/,
  TWILIO_ACCOUNT_SID: /^AC[a-f0-9]{32}$/i,
  TWILIO_AUTH_TOKEN: /^[a-f0-9]{32}$/i,
}
function validUrl(value: string) {
  try {
    const url = new URL(value)
    return (
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      (url.protocol === 'https:' ||
        (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
    )
  } catch {
    return false
  }
}
function validate(c: Connection, v: Values) {
  for (const { key, label, kind } of c.fields) {
    if (key === 'INSTAGRAM_TOKEN' && v.INSTAGRAM_MODE === 'linked') continue
    if (key === 'INSTAGRAM_ID' && v.INSTAGRAM_MODE !== 'linked' && v[key] === undefined) continue
    if (key === 'META_PAGE_ID' && v[key] === undefined) continue
    const val = v[key]
    if (!val || !val.trim()) return 'Enter ' + label + '.'
    if (
      /[\p{Cc}\p{Cf}\u2028\u2029]/u.test(val) ||
      (kind !== 'password' && /\s/.test(val)) ||
      (kind === 'id' && !/^\d{1,32}$/.test(val)) ||
      (kind === 'phone' && !/^\+[1-9]\d{6,14}$/.test(val)) ||
      (kind === 'mode' && !['unified', 'direct', 'linked'].includes(val)) ||
      (kind === 'url' && !validUrl(val)) ||
      (!kind && !(formats[key] ?? /^.{8,}$/).test(val)) ||
      (['META_PAGE_TOKEN', 'INSTAGRAM_TOKEN', 'WHATSAPP_TOKEN'].includes(key) &&
        (val.length < 16 ||
          /^\d+$|^[a-f0-9]{32}$|^[a-f0-9]{64}$/i.test(val) ||
          val === v.META_APP_SECRET))
    )
      return 'Check the format of ' + label + '.'
  }
  if (c.id === 'whatsapp' && v.WHATSAPP_BUSINESS_ID === v.WHATSAPP_PHONE_ID)
    return 'The WhatsApp Business Account ID and Phone number ID must be different.'
  if (c.id === 'instagram' && v.INSTAGRAM_MODE === 'linked' && !v.META_PAGE_TOKEN)
    return 'Save your Messenger Page first or choose Instagram Login.'
  try {
    serialize(v)
  } catch {
    return 'Use single-line values without control characters or mixed quote types.'
  }
}
export function connectionRoutes(
  app: FastifyInstance,
  digest: (input: string) => string,
  root = '/connections',
  pageCheck = checkMessengerToken,
  mailCheck = checkMail,
  instagramCheck = instagramAccount,
) {
  function current(c: Connection, business: string) {
    const dir = join(
      connectionRoot(root, business),
      ['messenger', 'instagram'].includes(c.id) ? 'meta' : c.id,
    )
    const values = readSettings(dir)
    const revision = digest(JSON.stringify(['connection', business, c.id, values]))
    return { dir, values, revision }
  }
  app.get('/v1/connections', async (req) =>
    connections
      .filter((c) => businessOf(req) === 'main' || c.group !== 'Inbox')
      .map((c): ConnectionState => {
        const { values, revision } = current(c, businessOf(req))
        const saved = c.fields.filter((f) => !!values[f.key]).map((f) => f.key)
        return {
          id: c.id,
          saved,
          revision,
          linked: c.id === 'instagram' && values.INSTAGRAM_MODE === 'linked',
          ...(values.INSTAGRAM_MODE === 'unified' && c.id === 'instagram' ? { unified: true } : {}),
          legacy:
            businessOf(req) === 'main' && !saved.length && existsSync(join(root, c.id + '.legacy')),
        }
      }),
  )
  app.post(
    '/v1/connections/:id/:action',
    { config: { rateLimit: { max: 24, timeWindow: '1 minute' } } },
    async (req, res) => {
      const { id, action } = req.params as { id: string; action: string }
      const c = connections.find((item) => item.id === id)
      const fail = (error: string, status = 400) => res.code(status).send({ error })
      if (
        !c ||
        (businessOf(req) !== 'main' && c.group === 'Inbox') ||
        !['check', 'save'].includes(action)
      )
        return fail('Unknown connection.', 404)
      const body = (action === 'save' ? save : data).safeParse(req.body).data
      if (
        !body ||
        !Object.keys(body.fields).length ||
        Object.keys(body.fields).some((k) => !c.fields.some((f) => f.key === k))
      )
        return fail('Enter a setting to check.')
      const { dir, values, revision } = current(c, businessOf(req))
      if (!equal(revision, body.revision))
        return fail('Settings changed. Refresh and check again.', 409)
      const merged = { ...values, ...body.fields }
      if (merged.INSTAGRAM_MODE === 'linked') delete merged.INSTAGRAM_TOKEN
      const tokenInstagram = id === 'instagram' && merged.INSTAGRAM_MODE !== 'linked'
      if (
        tokenInstagram &&
        values.INSTAGRAM_MODE &&
        values.INSTAGRAM_MODE !== merged.INSTAGRAM_MODE &&
        !body.fields.INSTAGRAM_TOKEN
      )
        return fail('Enter a token for the selected login method.')
      if (
        id === 'instagram' &&
        values.META_PAGE_TOKEN &&
        merged.META_APP_SECRET !== values.META_APP_SECRET
      )
        return fail(
          'Keep the shared Meta app secret unchanged. Manage the saved secret from Messenger.',
        )
      if (
        tokenInstagram &&
        merged.INSTAGRAM_TOKEN === values.META_PAGE_TOKEN &&
        values.META_PAGE_TOKEN
      )
        return fail('Use the token generated in the Instagram setup for the selected login method.')
      const error = validate(c, merged)
      if (error) return fail(error)
      const sid = req.session.get('sid')
      const sign = (expires: number, pageId?: string, instagramId?: string) =>
        digest(
          JSON.stringify([
            'save-connection',
            sid,
            id,
            revision,
            merged,
            expires,
            pageId,
            instagramId,
            id === 'messenger' ? process.env.MESSENGER_APP_ID : null,
          ]),
        )
      // Bind the check to this session, provider, exact replacement and previous file.
      if (action === 'save') {
        const checked = save.parse(body)
        if (
          checked.expires <= Date.now() ||
          tokenInstagram !== Boolean(checked.instagramId) ||
          !equal(checked.proof, sign(checked.expires, checked.pageId, checked.instagramId))
        )
          return fail('Check these settings again before saving.', 409)
        if (checked.pageId) merged.META_PAGE_ID = checked.pageId
        if (checked.instagramId) merged.INSTAGRAM_ID = checked.instagramId
        const identifier = (
          {
            messenger: 'META_PAGE_ID',
            instagram: 'INSTAGRAM_ID',
            whatsapp: 'WHATSAPP_PHONE_ID',
          } as Record<string, string>
        )[id]
        if (identifier && values[identifier] && merged[identifier] !== values[identifier])
          return fail('Keep the existing primary account. Use Add account for a different ID.', 409)
        try {
          if (id === 'messenger' || id === 'instagram') toMeta(merged, 'placeholder-verify-token')
          writeSettings(dir, merged)
        } catch {
          return fail(
            'Could not write the private settings file. Previous settings were kept.',
            500,
          )
        }
        return { ok: true }
      }
      let message = 'Local format check passed. No account sign-in was attempted.'
      if (id === 'whatsapp')
        message =
          'Format checked locally. Confirm the phone number ID ending in ' +
          merged.WHATSAPP_PHONE_ID!.slice(-4) +
          '. A new inbound test will confirm the connection.'
      let pageId: string | undefined
      let instagramId: string | undefined
      if (tokenInstagram) {
        const profile = await instagramCheck(
          merged.INSTAGRAM_TOKEN!,
          merged.INSTAGRAM_MODE === 'unified' ? 'unified' : 'direct',
          merged.INSTAGRAM_ID,
        )
        if ('error' in profile) return fail(profile.error, 422)
        if (merged.INSTAGRAM_ID && profile.id !== merged.INSTAGRAM_ID)
          return fail(
            'The Instagram user ID does not match the token. Check the selected professional account.',
            422,
          )
        instagramId = profile.id
        message =
          'Instagram confirmed @' +
          profile.username +
          ' (' +
          instagramId +
          '). Check the username before saving. A test DM will confirm message delivery.'
      }
      if (id === 'messenger') {
        const page = await pageCheck(
          merged.META_PAGE_TOKEN!,
          merged.META_APP_SECRET!,
          fetch,
          merged.META_PAGE_ID,
        )
        if ('error' in page) return fail(page.error, 422)
        if (merged.META_PAGE_ID && page.id !== merged.META_PAGE_ID)
          return fail(
            'The token belongs to a different ID. Copy the Page ID and token from the same Facebook Page row.',
            422,
          )
        if (merged.INSTAGRAM_MODE === 'linked' && values.META_PAGE_ID !== page.id)
          return fail(
            'This Page differs from the one used by linked Instagram. Keep the original Page or switch Instagram to direct login first.',
          )
        pageId = page.id
        message =
          'messagingVerified' in page
            ? 'Meta verified Page ' +
              page.id +
              ' and its pages_messaging permission. Confirm the Page ID before saving.'
            : 'matchedOnly' in page
              ? 'The token matches ID ' +
                page.id +
                '. Meta restricted the Page details. Confirm this number appears under your Facebook Page name before saving.'
              : 'Facebook Page confirmed · ' +
                page.name.replace(/[\p{Cc}\p{Cf}]/gu, ' ').slice(0, 100) +
                ' (' +
                page.id +
                '). Confirm this is your business Page before saving.'
      }
      if (id === 'hostinger') {
        try {
          await mailCheck(merged.HOSTINGER_PASSWORD!, join(dir, 'imap-ca.pem'))
        } catch {
          return fail(
            'Hostinger sign-in failed. Check the mailbox password and connection. Nothing was saved.',
            422,
          )
        }
        message = 'Hostinger IMAP and SMTP sign-in succeeded. No email was sent.'
      }
      if (values.META_APP_SECRET && values.META_APP_SECRET !== merged.META_APP_SECRET)
        message += ' This changes the app secret for Messenger and Instagram.'
      const expires = Date.now() + 300000
      return {
        message,
        expires,
        proof: sign(expires, pageId, instagramId),
        ...(instagramId ? { instagramId } : {}),
        ...(pageId ? { pageId } : {}),
      } satisfies Preview
    },
  )
}
