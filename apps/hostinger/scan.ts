import type { ImapFlow, MessageEnvelopeObject } from 'imapflow'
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
import { parseMail } from '../intake/parse.ts'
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
  const query = {
    envelope: true,
    uid: true,
    size: true,
    internalDate: true,
    source: { start: 0, maxLength: limit + 1 },
  }
  for (let from = Number(pos.through_uid) + 1; from <= last; from += 25) {
    const until = Math.min(last, from + 24)
    for await (const item of client.fetch(from + ':' + until, query, { uid: true })) {
      if (item.uid < from || item.uid > until) continue
      const received = item.internalDate ? new Date(item.internalDate) : new Date()
      const { due } = deadline(received)
      const raw = item.source
      if (!raw && item.size !== 0) throw Error('incomplete_fetch')
      if (raw && ownNotification(raw, account)) continue
      const large = (item.size ?? raw?.length ?? 0) > limit
      const content = await analyse(
        large ? undefined : (raw ?? Buffer.alloc(0)),
        item.envelope,
        account,
      )
      if (account !== 'email') content.draft = ''
      const id = randomUUID()
      const key = fingerprint(
        large || !raw?.length
          ? [folder, validity, item.uid].join(':')
          : (account === 'email' ? '' : account + ':') + raw.toString('base64'),
      )
      await transaction(async (db) => {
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
        if (plan)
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
      })
    }
    await pool.query(
      "UPDATE shadow_positions SET through_uid=greatest(through_uid,$2) WHERE folder=$1 AND scope='folder'",
      [folder, until],
    )
  }
  return 'online'
}
