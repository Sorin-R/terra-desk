import { isUpwork, upworkSource } from '../../packages/workflows/upwork.ts'
import type { FetchMessageObject, ImapFlow, MessageEnvelopeObject } from 'imapflow'
import { randomUUID } from 'node:crypto'
import {
  liveFolder,
  mailbox,
  shadowConfig,
  type ShadowContent,
  type ShadowConfig,
} from '../../packages/contracts/shadow.ts'
import type { Enquiry } from '../../packages/contracts/index.ts'
import { pool, transaction } from '../../packages/database/runtime.ts'
import { quoteMail, websiteChat } from '../../packages/workflows/quote-mail.ts'
import {
  senderFor,
  routeMessage,
  lockFilters,
  saveIncoming,
} from '../../packages/database/inbox-filter.ts'
import { fingerprint, open } from '../../packages/database/shadow.ts'
import { ownNotification } from '../../packages/database/form-notices.ts'
import { fetchedSource, parseMail } from '../intake/parse.ts'
import { deadline } from '../../packages/workflows/deadline.ts'
import {
  evidence,
  guard,
  localScope,
  sanitise,
  validateScope,
} from '../../packages/workflows/qualification.ts'

const limit = 512 * 1024
function held(reason: string): Enquiry {
  return {
    name: 'Manual review',
    email: '',
    details: 'Check the original in Hostinger.',
    subject: reason,
    flags: [reason],
  }
}
export async function analyse(
  source: Buffer | undefined,
  envelope?: MessageEnvelopeObject,
  account = 'email',
): Promise<ShadowContent> {
  const info: Enquiry & { replyTo?: string } =
    source && source.length <= limit
      ? await parseMail(source, true).catch(() => held('Unreadable message'))
      : held('Message exceeds 512 KiB')
  if (!info.email && info.name === 'Manual review') {
    info.subject = envelope?.subject?.slice(0, 200) || info.subject
    info.email = envelope?.from?.[0]?.address ?? ''
    info.name = envelope?.from?.[0]?.name || info.name
  }
  const chat = websiteChat(info.subject, account)
  const quoteForm =
    chat ||
    /\b(?:get a quote|quote form|quotation form|new quote request|quote request (?:form|submission|notification))\b/i.test(
      info.subject,
    ) ||
    (/\b(?:budget|timeline)\s*:/i.test(info.details) &&
      /\bproject details\s*:/i.test(info.details) &&
      /\be-?mail\s*:/i.test(info.details))
  if (
    /^(?:no[._-]?reply|do[._-]?not[._-]?reply|wordpress|mailer-daemon|notifications?|forms?)@/i.test(
      info.email,
    )
  )
    info.flags.push('Automated sender')
  const route = guard(info)
  const spans = evidence(info)
  const clean: Enquiry = {
    ...(info.messageId ? { messageId: info.messageId } : {}),
    name: info.name.slice(0, 160),
    email: info.email.slice(0, 254),
    subject: sanitise(info.subject),
    details: sanitise(info.details),
    flags: info.flags,
  }
  if (isUpwork(account, clean.email)) {
    if (info.flags.includes('Verify sender') || (envelope?.from && envelope.from.length !== 1))
      return {
        source: { ...clean, email: '' },
        route: 'manual',
        brief: 'Verify the sender in your mailbox.',
        draft: '',
      }
    return {
      source: upworkSource(clean),
      route: 'manual',
      brief: 'Check the opportunity in Upwork.',
      draft: '',
    }
  }
  if (quoteForm) return quoteMail(info, clean, chat)
  if (!info.details || info.details === 'No readable text')
    return { source: clean, route: 'manual', brief: 'Check the original message.', draft: '' }
  try {
    const { scope } = validateScope(localScope(spans, route), spans)
    return {
      source: clean,
      brief: scope.brief,
      draft: scope.draft ? 'Hello,\n\n' + scope.draft + '\n\nKind regards,\nExample Studio' : '',
      route: scope.route,
    }
  } catch {
    return {
      source: clean,
      route: 'manual',
      brief: 'Check the enquiry and its stated terms manually.',
      draft: '',
    }
  }
}

// Classify pre-upgrade rows without reading the remote mailbox or modifying review history.
export async function indexLegacyMail() {
  for (;;) {
    const { rows } = await pool.query(
      'SELECT id,payload FROM shadow_enquiries WHERE channel IS NULL LIMIT 50',
    )
    if (!rows.length) return
    for (const row of rows) {
      const content: ShadowContent = open(row.payload, row.id)
      await pool.query(
        'UPDATE shadow_enquiries SET channel=$2,has_draft=$3 WHERE id=$1 AND channel IS NULL',
        [row.id, content.quoteForm ? 'quote' : 'email', !!content.draft],
      )
    }
  }
}
// One consumer per database. Advance only after a full batch. Unique keys make an interrupted batch safe to replay.
export async function scan(client: ImapFlow, config: ShadowConfig, account = 'email') {
  const start = shadowConfig.parse(config)
  const box = await client.mailboxOpen(liveFolder, { readOnly: true })
  if (!box.readOnly) return 'read_only_required'
  if (box.path !== liveFolder) return 'folder_changed'
  const validity = String(box.uidValidity)
  if (validity !== start.validity || !box.uidNext) return 'folder_changed'
  const folder = (account === 'email' ? mailbox : account) + '/' + liveFolder
  await pool.query(
    "INSERT INTO shadow_positions(folder,scope,validity,baseline,through_uid) VALUES($1,'folder',$2,$3,$3) ON CONFLICT DO NOTHING",
    [folder, validity, start.baseline],
  )
  const {
    rows: [pos],
  } = await pool.query("SELECT * FROM shadow_positions WHERE folder=$1 AND scope='folder'", [
    folder,
  ])
  if (
    pos.validity !== validity ||
    Number(pos.baseline) !== start.baseline ||
    Number(pos.through_uid) >= box.uidNext
  )
    return 'folder_changed'
  const last = box.uidNext - 1
  for (let from = Number(pos.through_uid) + 1; from <= last; from += 25) {
    const until = Math.min(last, from + 24)
    for await (const item of client.fetch(from + ':' + until, scanQuery, { uid: true })) {
      if (item.uid < from || item.uid > until) continue
      await captureMail(item, account, folder, validity)
    }
    await pool.query(
      "UPDATE shadow_positions SET through_uid=greatest(through_uid,$2) WHERE folder=$1 AND scope='folder'",
      [folder, until],
    )
  }
  return 'online'
}

// Explicit operator action. Never change shadow_positions or fetch old non-Upwork bodies.
export async function importUpwork(client: ImapFlow, config: ShadowConfig) {
  const { validity, baseline } = shadowConfig.parse(config)
  const box = await client.mailboxOpen(liveFolder, { readOnly: true })
  if (!box.readOnly || box.path !== liveFolder || String(box.uidValidity) !== validity)
    throw Error('Mailbox identity changed')
  if (!baseline) return 0
  const ids = await client.search({ from: 'upwork', uid: '1:' + baseline }, { uid: true })
  if (!ids || !ids.length) return 0
  let added = 0
  for (let i = 0; i < ids.length; i += 50) {
    const matches: number[] = []
    for await (const item of client.fetch(
      ids.slice(i, i + 50),
      { uid: true, envelope: true },
      { uid: true },
    )) {
      const sender = item.envelope?.from
      if (
        item.uid <= baseline &&
        sender?.length === 1 &&
        isUpwork('email', sender[0]?.address ?? '') &&
        item.envelope?.to?.some((v) => v.address?.toLowerCase() === mailbox)
      )
        matches.push(item.uid)
    }
    if (!matches.length) continue
    for await (const item of client.fetch(matches, scanQuery, { uid: true })) {
      if (!matches.includes(item.uid)) continue
      if (await captureMail(item, 'email', mailbox + '/' + liveFolder, validity, true)) added++
    }
  }
  return added
}
const scanQuery = {
  envelope: true,
  uid: true,
  size: true,
  internalDate: true,
  source: { start: 0, maxLength: limit + 1 },
}

async function captureMail(
  item: FetchMessageObject,
  account: string,
  folder: string,
  validity: string,
  history = false,
) {
  const received = item.internalDate ? new Date(item.internalDate) : new Date()
  const { due } = deadline(received)
  const raw = fetchedSource(item, limit)
  if (ownNotification(raw, account)) return false
  const large = (item.size ?? raw.length) > limit
  const content = await analyse(large ? undefined : raw, item.envelope, account)
  if (history && !isUpwork(account, content.source.email)) return false
  if (account !== 'email') content.draft = ''
  const id = randomUUID()
  const key = fingerprint(
    large || !raw.length
      ? [folder, validity, item.uid].join(':')
      : (account === 'email' ? '' : account + ':') + raw.toString('base64'),
  )
  return transaction(async (db) => {
    await lockFilters(db)
    const channel = content.quoteForm ? 'quote' : 'email'
    const { keys } = senderFor(content, account)
    const text = content.source.subject + ' ' + content.source.details
    const plan = await routeMessage(
      db,
      channel,
      keys,
      text,
      key,
      (!!content.quoteForm && !content.customer) || large || !keys.length,
      account,
    )
    if (!plan) return false
    await saveIncoming(db, plan, {
      id,
      account,
      key,
      folder,
      validity,
      uid: item.uid,
      received,
      due,
      content,
    })
    return true
  })
}
