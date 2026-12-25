import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { receiverDesign } from '../../terra-forms/project.ts'
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { businessOf } from './business.ts'
import { trial, preparing, live } from './deployment.ts'
import { pool, transaction } from '../../packages/database/runtime.ts'
import { fingerprint, open, seal } from '../../packages/database/shadow.ts'
import { deadline } from '../../packages/workflows/deadline.ts'
import { customerAddress, chatLead } from '../../packages/workflows/quote-mail.ts'
import { localTest } from '../../packages/workflows/pilot-reply.ts'
import type { ShadowContent } from '../../packages/contracts/shadow.ts'
import { design, problem, type Design } from '../../terra-forms/model.ts'
import { normalise, render, schema } from '../../terra-forms/engine.ts'

const path = '/v1/agent/forms'

function fail(message: string, statusCode = 422): never {
  throw Object.assign(Error(message), { statusCode, review: true })
}
function uuid(req: FastifyRequest) {
  return z.uuid().safeParse((req.params as { id?: string }).id).data ?? fail('Unavailable', 404)
}
const available = live || localTest
async function publication(req: FastifyRequest, id: string) {
  if (!available) fail('Forms are paused.', 404)
  const {
    rows: [f],
  } = await pool.query(
    `SELECT f.id,f.publication AS version,f.link,f.published,f.key_hash,l.account,a.address FROM terra_forms.forms f
 JOIN terra_forms.links l ON l.business=f.business AND l.link=f.link
 JOIN desk_accounts a ON a.id=l.account AND a.business=l.business AND a.active AND a.channel='email'
 WHERE f.id=$1 AND f.published IS NOT NULL`,
    [id],
  )
  if (!f) fail('This form is unavailable.', 404)
  const parsed = design.safeParse(f.published)
  if (!parsed.success || problem(parsed.data)) fail('Invalid receiver configuration.', 503)
  const definition = parsed.data
  if (definition.access !== 'web') {
    const token = req.headers.authorization?.match(/^Bearer (tf_[0-9a-f]{64})$/)?.[1]
    if (
      !token ||
      typeof f.key_hash !== 'string' ||
      Buffer.byteLength(f.key_hash) !== 64 ||
      !timingSafeEqual(
        Buffer.from(f.key_hash),
        Buffer.from(fingerprint('forms:' + id + ':' + token)),
      )
    )
      fail('Valid form key required.', 401)
  }
  return { ...f, design: definition } as {
    id: string
    version: number
    link: string
    design: Design
    account: string
    address: string
  }
}

export function formRoutes(app: FastifyInstance) {
  app.get('/forms', async (_req, res) => res.redirect('/forms/'))
  app.get('/forms/*', async (req, res) => {
    const asset = (req.params as { '*': string })['*'] || 'index.html'
    if (!/^(index\.html|send\.js|existing\.js|assets\/[\w.-]+\.(css|js|woff2))$/.test(asset))
      fail('Unavailable', 404)
    if (asset === 'existing.js')
      res
        .header('Cross-Origin-Resource-Policy', 'cross-origin')
        .header('Access-Control-Allow-Origin', '*')
    const content = await readFile(resolve('terra-forms/dist', asset)).catch(() =>
      fail('Unavailable', 404),
    )
    const mime = asset.endsWith('.js')
      ? 'text/javascript'
      : asset.endsWith('.css')
        ? 'text/css'
        : asset.endsWith('.woff2')
          ? 'font/woff2'
          : 'text/html'
    return res.header('Cache-Control', 'no-cache').type(mime).send(content)
  })
  app.get(path, async (req) => {
    const b = businessOf(req)
    const { rows: businesses } = await pool.query('SELECT id,name FROM businesses ORDER BY name')
    const { rows: accounts } = await pool.query(
      "SELECT id,address FROM desk_accounts WHERE business=$1 AND channel='email' AND active AND (id<>'email' OR $2 OR EXISTS(SELECT 1 FROM shadow_watch WHERE last_ok IS NOT NULL)) ORDER BY address",
      [b, localTest],
    )
    const {
      rows: [link],
    } = await pool.query('SELECT account FROM terra_forms.links WHERE business=$1', [b])
    const { rows: forms } = await pool.query(
      `SELECT f.id,f.version,f.draft,f.published,f.key_hash IS NOT NULL AS "hasKey",l.link IS NOT NULL connected,
 count(r.id)::int total,count(r.enquiry)::int desk,count(*) FILTER(WHERE r.state='accepted')::int accepted,count(*) FILTER(WHERE r.state IN ('pending','sending'))::int pending,count(*) FILTER(WHERE r.state='attention')::int attention
 FROM terra_forms.forms f LEFT JOIN terra_forms.links l ON l.business=f.business AND l.link=f.link
 LEFT JOIN terra_forms.receipts r ON r.form=f.id WHERE f.business=$1 GROUP BY f.id,l.link ORDER BY f.changed DESC`,
      [b],
    )
    return {
      businesses,
      accounts,
      account: link?.account ?? null,
      forms,
      available,
    }
  })
  app.post(path + '/connection', async (req) => {
    if (!available) fail('Connections are paused.', 403)
    const b = businessOf(req)
    const { account } =
      z.strictObject({ account: z.string().min(1).max(60).nullable() }).safeParse(req.body).data ??
      fail('Choose an account.')
    return transaction(async (db) => {
      await db.query('SELECT id FROM businesses WHERE id=$1 FOR UPDATE', [b])
      if (!account) {
        await db.query('DELETE FROM terra_forms.links WHERE business=$1', [b])
        await db.query(
          'UPDATE terra_forms.forms SET published=NULL,link=NULL,key_hash=NULL,version=version+1 WHERE business=$1',
          [b],
        )
      } else {
        const r = await db.query(
          `INSERT INTO terra_forms.links(business,account,link) SELECT business,id,$3 FROM desk_accounts WHERE id=$1 AND business=$2 AND channel='email' AND active AND (id<>'email' OR $4 OR EXISTS(SELECT 1 FROM shadow_watch WHERE last_ok IS NOT NULL)) ON CONFLICT DO NOTHING`,
          [account, b, randomUUID(), localTest],
        )
        if (!r.rowCount) fail('Check the active mailbox and refresh the connection.', 409)
      }
      return { ok: true }
    })
  })
  // The generator owns projects. Desk only registers a private receiving contract.
  app.post(path + '/receivers', { bodyLimit: 512000 }, async (req) => {
    if (!available || trial || preparing) fail('Connections are paused.', 403)
    const b = businessOf(req)
    const input = receiverDesign(req.body)
    if (!input)
      fail(
        'Choose a Terra Forms project for Desk delivery. Check the fields and delivery settings.',
      )
    const id = randomUUID()
    const token = 'tf_' + randomBytes(32).toString('hex')
    return transaction(async (db) => {
      await db.query('SELECT id FROM businesses WHERE id=$1 FOR UPDATE', [b])
      const r = await db.query(
        `INSERT INTO terra_forms.forms(id,business,draft,published,version,publication,link,key_hash)
         SELECT $1,l.business,$2,$2,1,1,l.link,$3 FROM terra_forms.links l
         JOIN desk_accounts a ON a.id=l.account AND a.business=l.business
         WHERE l.business=$4 AND a.active AND a.channel='email'`,
        [id, input, fingerprint('forms:' + id + ':' + token), b],
      )
      if (!r.rowCount) fail('Connect an active Terra Desk mailbox first.', 409)
      return { id, token }
    })
  })
  app.post(path, async (req) => {
    if (trial || preparing) fail('This installation is read-only.', 403)
    const b = businessOf(req)
    const { id, version, action } =
      z
        .strictObject({
          id: z.uuid(),
          version: z.number().int().nonnegative(),
          action: z.enum(['pause', 'key', 'revoke']),
        })
        .safeParse(req.body).data ?? fail('Check the form.')
    return transaction(async (db) => {
      await db.query('SELECT id FROM businesses WHERE id=$1 FOR UPDATE', [b])
      const {
        rows: [old],
      } = await db.query(
        'SELECT version,published FROM terra_forms.forms WHERE business=$1 AND id=$2 FOR UPDATE',
        [b, id],
      )
      if (!old || old.version !== version)
        fail('This connection has changed. Reload before editing.', 409)
      let token: string | undefined
      if (action === 'pause')
        await db.query(
          'UPDATE terra_forms.forms SET link=NULL,published=NULL,key_hash=NULL WHERE business=$1 AND id=$2',
          [b, id],
        )
      else if (action === 'key' || action === 'revoke') {
        if (!old?.published || old.published.access === 'web') fail('Choose a private receiver.')
        if (action === 'key') token = 'tf_' + randomBytes(32).toString('hex')
        await db.query('UPDATE terra_forms.forms SET key_hash=$3 WHERE business=$1 AND id=$2', [
          b,
          id,
          token ? fingerprint('forms:' + id + ':' + token) : null,
        ])
      }
      await db.query(
        'UPDATE terra_forms.forms SET version=version+1,changed=now() WHERE business=$1 AND id=$2',
        [b, id],
      )
      return { id, token }
    })
  })
  app.get(path + '/file/:id', async (req, res) => {
    const id = uuid(req)
    const {
      rows: [row],
    } = await pool.query(
      'SELECT r.attachment FROM terra_forms.receipts r JOIN terra_forms.forms f ON f.id=r.form WHERE f.business=$1 AND r.id=$2',
      [businessOf(req), id],
    )
    if (!row?.attachment) fail('Unavailable', 404)
    const data = open(row.attachment, 'file:' + id)
    return res
      .header('Content-Disposition', 'attachment; filename="attachment.' + data.ext + '"')
      .type('application/octet-stream')
      .send(Buffer.from(data.content, 'base64'))
  })
  app.get('/f/:id', async (req, res) => {
    res.header('Cache-Control', 'no-store')
    if ((req.query as { status?: string }).status === '1') {
      // Existing websites can check availability before collecting contact details.
      const active =
        available &&
        !!(
          await pool.query(
            `SELECT 1 FROM terra_forms.forms f JOIN terra_forms.links l ON l.business=f.business AND l.link=f.link
         JOIN desk_accounts a ON a.id=l.account AND a.business=l.business AND a.active AND a.channel='email'
         WHERE f.id=$1 AND f.published->>'access'='web'`,
            [uuid(req)],
          )
        ).rowCount
      return res.header('Access-Control-Allow-Origin', '*').send({ available: active })
    }
    const f = await publication(req, uuid(req))
    if (f.design.access !== 'web')
      return {
        name: f.design.title,
        parameters: z.toJSONSchema(schema(f.design), {
          unrepresentable: 'any',
        }),
      }
    const html = render(f.design, f.version)
    return res
      .removeHeader('x-frame-options')
      .header(
        'Content-Security-Policy',
        "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'none'; frame-ancestors https: " +
          (live ? "'self'" : 'http:') +
          "; base-uri 'none'",
      )
      .type('text/html')
      .send(html)
  })
  app.options('/f/:id', async (req, res) => {
    const f = await publication(req, uuid(req))
    if (!f.design.origin || f.design.origin !== req.headers.origin || f.design.access !== 'web')
      fail('Website not connected.', 403)
    return res
      .header('Vary', 'Origin')
      .header('Access-Control-Allow-Origin', f.design.origin)
      .header('Access-Control-Allow-Methods', 'POST')
      .header('Access-Control-Allow-Headers', 'Content-Type')
      .code(204)
      .send()
  })
  app.post(
    '/f/:id',
    {
      bodyLimit: 1500000,
      config: {
        rateLimit: {
          max: 20,
          timeWindow: '1 minute',
          keyGenerator: (req) => String((req.params as { id: string }).id),
        },
      },
    },
    async (req, res) => {
      res.header('Cache-Control', 'no-store')
      const f = await publication(req, uuid(req))
      const {
        version,
        website_check: _websiteCheck,
        ...input
      } = z
        .object({
          version: z.number().optional(),
          website_check: z.literal('').optional(),
        })
        .passthrough()
        .safeParse(req.body).data ?? fail('Check your answers.')
      const external =
        f.design.access === 'web' && f.design.origin && req.headers.origin === f.design.origin
      if (external)
        res.header('Vary', 'Origin').header('Access-Control-Allow-Origin', f.design.origin)
      if (f.design.access === 'web' && !external && version !== f.version)
        fail('The form changed. Refresh and try again.', 409)
      const submission = normalise(f.design, input)
      if (typeof submission === 'string') fail(submission)
      const { submissionId, answers, details, attachment } = submission
      const digest = fingerprint(JSON.stringify(submission))
      return transaction(async (db) => {
        const current = await db.query(
          "SELECT 1 FROM terra_forms.forms WHERE id=$1 AND publication=$2 AND link=$3 AND (published->>'access'='web' OR key_hash=$4) FOR UPDATE",
          [
            f.id,
            f.version,
            f.link,
            fingerprint('forms:' + f.id + ':' + req.headers.authorization?.slice(7)),
          ],
        )
        if (!current.rowCount) fail('The form changed. Refresh and try again.', 409)
        const {
          rows: [previous],
        } = await db.query(
          'SELECT digest FROM terra_forms.receipts WHERE form=$1 AND submission=$2',
          [f.id, submissionId],
        )
        if (previous) {
          if (previous.digest !== digest) fail('Submission ID already used.', 409)
          return { received: true }
        }
        const recent = await db.query(
          "SELECT 1 FROM terra_forms.receipts WHERE form=$1 AND created>now()-interval '1 hour' LIMIT 1 OFFSET 99",
          [f.id],
        )
        if (recent.rowCount) fail('Submission limit reached. Try later.', 429)
        const id = randomUUID(),
          chat = f.design.access === 'chat'
        const email = answers.email ?? '',
          name =
            answers.name ||
            [answers.first_name, answers.last_name].filter(Boolean).join(' ') ||
            'Website visitor'
        const eligible =
          customerAddress(email) &&
          !(
            await db.query(
              "SELECT 1 FROM desk_accounts WHERE channel='email' AND lower(address)=lower($1)",
              [email],
            )
          ).rowCount
        const subject = (chat ? '[Chat] ' : '') + f.design.title
        const content: ShadowContent = {
          quoteForm: true,
          source: {
            name: 'Terra Forms',
            email: f.address,
            subject,
            details,
            flags: [],
          },
          customer: {
            name,
            email: eligible ? email : '',
            company: answers.company ?? '',
            service: answers.service ?? '',
            timeline: answers.timeline ?? '',
            budget: answers.budget ?? '',
          },
          route: eligible ? 'lead' : 'manual',
          brief: eligible
            ? 'Submitted through Terra Forms. Check the supplied address before replying.'
            : 'No usable reply email. Review the submitted details.',
          draft: '',
          ...(attachment ? { formFile: true } : {}),
        }
        const emailOnly = f.design.delivery === 'email'
        if (!emailOnly)
          await db.query('SELECT terra_forms.receive($1,$2,$3,$4,$5,$6,$7,$8)', [
            f.id,
            f.link,
            id,
            fingerprint('form:' + f.id + ':' + submissionId),
            deadline(new Date()).due,
            eligible,
            seal(content, id),
            chat ? seal(chatLead(), 'agent:' + id) : null,
          ])
        const ext = attachment
          ? answers[f.design.fields.find((x) => x.type === 'file')!.key]!.split('.').pop()
          : null
        const notify =
          f.design.delivery === 'desk'
            ? null
            : seal(
                {
                  account: f.account,
                  address: f.address,
                  title: subject,
                  details,
                  emailOnly,
                  ...(emailOnly ? { replyTo: eligible ? email : null, attachment, ext } : {}),
                },
                'notice:' + id,
              )
        await db.query(
          'INSERT INTO terra_forms.receipts(id,form,submission,digest,account,notification,attachment,state,enquiry) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
          [
            id,
            f.id,
            submissionId,
            digest,
            f.account,
            notify,
            attachment && !emailOnly ? seal({ content: attachment, ext }, 'file:' + id) : null,
            notify ? 'pending' : 'desk_only',
            emailOnly ? null : id,
          ],
        )
        return { received: true }
      })
    },
  )
}
