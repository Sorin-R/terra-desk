import type { PoolClient } from 'pg'
import type { ShadowContent } from '../../packages/contracts/shadow.ts'
import type { Job } from '../../packages/contracts/jobs.ts'
import type { Settings } from '../../packages/contracts/automation.ts'
import { paid, type Signal } from '../../packages/workflows/automation.ts'
import { open } from '../../packages/database/shadow.ts'
import { dailyBilling } from './billing.ts'
import { jobKey } from './job-store.ts'
import { snapshot, type QuoteRow } from './quotes.ts'

export async function signals(db: PoolClient, b: string, rules: Settings['rules']) {
  const out: Signal[] = [],
    addresses = new Map<string, number>()
  const since = (trigger: Signal['trigger']) => rules.find((r) => r.trigger === trigger)?.since
  const quote = since('Quote idle'),
    reply = since('Reply received')
  const email = (v: string) => v.trim().toLowerCase()
  function contact(value: string, at: number) {
    if (!value) return
    const k = email(value)
    addresses.set(k, Math.max(at, addresses.get(k) ?? 0))
  }
  if (quote !== undefined || reply !== undefined) {
    const rows = await db.query(
      `SELECT e.id,e.payload,e.received,e.eligible,e.archived,t.payload shared,
 EXISTS(SELECT FROM inbox_delivery WHERE enquiry=e.id AND state='accepted')
 OR EXISTS(SELECT FROM shadow_reviews WHERE enquiry=e.id AND action='manual') answered
 FROM shadow_enquiries e JOIN desk_accounts a ON a.id=e.account LEFT JOIN shared_threads t ON t.business=a.business AND t.message=e.id
 WHERE a.business=$1 AND e.received>=$2`,
      [b, new Date(Math.min(quote ?? Infinity, reply ?? Infinity))],
    )
    for (const r of rows.rows) {
      const mail: ShadowContent = open(r.payload, r.id)
      const address = mail.quoteForm ? mail.customer?.email : mail.source.email
      if (address) contact(address, +r.received)
      const subject = mail.source.subject ?? ''
      if (!r.eligible || mail.quoteForm || !/^\s*(?:re|aw|sv)\s*:/i.test(subject)) continue
      const closed = r.shared && open(r.shared, 'thread:' + b + ':' + r.id).status !== 'Open'
      out.push({
        trigger: 'Reply received',
        key: 'reply:' + r.id,
        label: subject.slice(0, 160),
        at: +r.received,
        stop: r.answered || r.archived || closed ? 'Conversation handled' : undefined,
      })
    }
  }
  if (quote !== undefined || since('Payment received') !== undefined) {
    const billing = await dailyBilling(db, b, 'live')
    const clients = new Map(billing.clients.map((c) => [c.id, c.email])),
      projects = new Map(billing.projects.map((p) => [p.id, p.client]))
    for (const bill of billing.bills) {
      if (!bill.paidAt) continue
      const address = clients.get(projects.get(bill.project) ?? '')
      if (address) contact(address, bill.paidAt)
      out.push({
        trigger: 'Payment received',
        currency: bill.currency ?? 'GBP',
        key: 'payment:' + bill.id,
        label: bill.number || bill.description,
        at: bill.paidAt,
        stop: billing.connected && paid(bill) ? undefined : 'Payment no longer confirmed',
      })
    }
  }
  if (quote !== undefined) {
    const rows = await db.query<QuoteRow>(
      "SELECT * FROM quote_versions WHERE business=$1 AND current_version AND status='Approved' AND approved>=$2 AND expires>clock_timestamp()",
      [b, new Date(quote)],
    )
    for (const row of rows.rows) {
      const { input } = snapshot(row)
      if (input.deposit?.mode === 'sandbox') continue
      const at = +row.approved!
      out.push({
        trigger: 'Quote idle',
        key: 'quote:' + row.id + ':' + row.version,
        label: input.title,
        at,
        stop:
          (addresses.get(email(input.email)) ?? 0) >= at
            ? 'Later message or payment from this address'
            : undefined,
      })
    }
  }
  if (since('Job completed') !== undefined) {
    const cancelled = new Set(
      (
        await db.query("SELECT id FROM visits WHERE business=$1 AND state='Cancelled'", [b])
      ).rows.map((r) => r.id),
    )
    for (const r of (await db.query('SELECT id,payload FROM field_jobs WHERE business=$1', [b]))
      .rows) {
      const j: Job = open(r.payload, jobKey(b, r.id))
      if (j.closed)
        out.push({
          trigger: 'Job completed',
          key: 'job:' + j.id,
          label: j.title,
          at: j.closed,
          stop:
            cancelled.has(j.appointment) || cancelled.has(j.origin) ? 'Visit cancelled' : undefined,
        })
    }
  }
  return out
}
