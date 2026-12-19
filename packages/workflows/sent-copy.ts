import type { ImapFlow } from 'imapflow'
import { messageId } from './delivery-check.ts'

type Connection = Pick<ImapFlow, 'list' | 'mailboxOpen' | 'search' | 'fetchOne' | 'append' | 'noop'>
export async function fileSentCopy(
  client: Connection,
  copy: { id: string; date: Date; raw: Buffer; verifyOnly: boolean },
  reserveAppend: () => Promise<boolean>,
  fixture = false,
) {
  const boxes = await client.list()
  const folders = boxes.filter(
    (b) =>
      b.listed &&
      !b.flags.has('\\Noselect') &&
      (fixture
        ? b.path === 'Sent'
        : b.specialUse === '\\Sent' && b.specialUseSource === 'extension'),
  )
  if (folders.length !== 1) throw Error('sent_folder_unavailable')
  const path = folders[0]!.path
  const selected = await client.mailboxOpen(path, { readOnly: true })
  if (!selected.readOnly || selected.path !== path) throw Error('wrong_folder')
  const id = messageId(copy.id)
  async function present() {
    const hits = await client.search({ header: { 'Message-ID': id } }, { uid: true })
    if (!Array.isArray(hits)) throw Error('search_unavailable')
    if (!hits.length) return false
    if (hits.length !== 1) throw Error('conflicting_copies')
    // IMAP HEADER searches match substrings. Verify the exact field before reporting success.
    const row = await client.fetchOne(String(hits[0]), { headers: ['Message-ID'] }, { uid: true })
    if (
      !row ||
      row.headers?.toString('utf8').trim().replace(/\s+/g, ' ').toLowerCase() !==
        'message-id: ' + id.toLowerCase()
    )
      throw Error('message_id_mismatch')
    return true
  }
  if (await present()) return
  // Persist the one-use reservation before APPEND. If the server acknowledgment
  // is lost, subsequent attempts can only search, never send or append again.
  if (copy.verifyOnly || !(await reserveAppend())) throw Error('verification_pending')
  await client.append(path, copy.raw, ['\\Seen'], copy.date)
  await client.noop()
  if (!(await present())) throw Error('verification_pending')
}
