import { randomUUID } from 'node:crypto'
import type { PoolClient } from 'pg'
import type { Invitation, Feedback, Command } from '../../packages/contracts/automation.ts'
import type { Contact, FeedbackAction } from '../../packages/contracts/support.ts'
import { open, seal } from '../../packages/database/shadow.ts'
import { deny, logAction } from './audit.ts'
import { portalThread, intake, unpack } from './support-store.ts'

const key = (b: string, id: string) => 'feedback:' + b + ':' + id
export async function lockFeedback(db: PoolClient, b: string) {
  await db.query("SELECT pg_advisory_xact_lock(hashtext('feedback'),hashtext($1))", [b])
}
// Merged contacts inherit the most restrictive invitation preference.
export const preferences =
  'SELECT DISTINCT coalesce(p.joined_to,p.id) person FROM feedback_optouts f JOIN people p ON p.business=f.business AND p.id=f.person WHERE f.business=$1'
export async function responses(db: PoolClient, b: string, person?: string) {
  const rows = await db.query(
    'SELECT f.id,f.payload,c.id ticket,c.payload data,c.business,c.thread FROM feedback_requests f LEFT JOIN support_cases c ON c.business=f.business AND c.id=f.ticket WHERE f.business=$1 AND ($2::uuid IS NULL OR f.person=$2) ORDER BY f.id',
    [b, person ?? null],
  )
  return rows.rows.map((r) => {
    const v: Invitation = open(r.payload, key(b, r.id))
    return {
      ...v,
      resolved:
        !v.ticket || !!(r.ticket && unpack({ ...r, id: r.ticket, payload: r.data }).ticket.closed),
    }
  })
}
async function update(db: PoolClient, b: string, v: Invitation) {
  await db.query('UPDATE feedback_requests SET payload=$3,ticket=$4 WHERE business=$1 AND id=$2', [
    b,
    v.id,
    seal(v, key(b, v.id)),
    v.ticket ?? null,
  ])
}
export async function invite(
  db: PoolClient,
  b: string,
  all: Feedback[],
  a: Extract<Command, { op: 'invite' | 'review' }>,
) {
  const p = all.find((p) =>
    a.op === 'invite' ? p.portal === a.portal : p.responses.some((r) => r.id === a.id),
  )
  if (!p || p.blocked || p.optedOut || !p.portal)
    deny('Check access, preferences and unresolved complaints.', 409)
  if (a.op === 'invite') {
    const job =
      p.available.find((j) => j.id === a.job) ?? deny('Choose a shared completed job.', 409)
    const id = randomUUID()
    const v: Invitation = {
      id,
      portal: p.portal,
      job: job.id,
      label: job.label,
      person: p.person,
      at: Date.now(),
    }
    const saved = await db.query(
      'INSERT INTO feedback_requests(business,id,person,job,portal,payload) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',
      [b, id, p.person, job.id, p.portal, seal(v, key(b, id))],
    )
    if (!saved.rowCount) deny('Feedback was already requested.', 409)
  } else {
    const v = p.responses.find((r) => r.id === a.id && r.portal === p.portal)
    if (!v?.score || v.review) deny('Review request unavailable.', 409)
    await update(db, b, { ...v, review: Date.now() })
  }
}
export async function portalFeedback(
  db: PoolClient,
  b: string,
  portal: string,
  p: Contact,
  jobs: string[],
  action: FeedbackAction | null,
) {
  if (action) await lockFeedback(db, b)
  if (action?.op === 'optout') {
    await db.query(
      'INSERT INTO feedback_optouts(business,person) VALUES($1,$2) ON CONFLICT DO NOTHING',
      [b, p.id],
    )
    await logAction(db, b, 'client', 'Declined feedback invitations', portal)
  }
  const optedOut = !!(
    await db.query('SELECT 1 FROM (' + preferences + ') o WHERE o.person=$2', [b, p.id])
  ).rowCount
  const items = await responses(db, b, p.id)
  const visible = () =>
    optedOut || items.some((x) => !x.resolved)
      ? []
      : items.filter(
          (x) =>
            x.portal === portal && jobs.includes(x.job) && !x.reviewText && (!x.score || x.review),
        )
  async function escalate(v: Invitation & { resolved: boolean }, text: string) {
    v.ticket = await intake(db, {
      business: b,
      thread: portalThread(portal),
      portal,
      customer: p.name,
      receipt: 'feedback-' + v.id + '-' + action?.op,
      route: null,
      title: 'Customer complaint · ' + v.label,
      text: 'Complaint · ' + text,
      ...(v.ticket ? { existing: v.ticket } : {}),
    })
    v.resolved = false
  }
  const problem = (s: string) =>
    /\b(complaint|complain|unhappy|dissatisfied|unsafe|unacceptable)\b/i.test(s)
  if (action?.op === 'review') {
    const v =
      visible().find((x) => x.id === action.id && x.review) ??
      deny('Review request unavailable.', 409)
    v.reviewText = action.text
    if (problem(action.text)) await escalate(v, action.text)
    await update(db, b, v)
    await logAction(db, b, 'client', 'Submitted private review', v.id)
  }
  if (action?.op === 'feedback') {
    const v =
      visible().find((x) => x.id === action.id && !x.score) ??
      deny('Feedback is no longer open.', 409)
    v.score = action.score
    v.text = action.text
    if (action.complaint || action.score <= 2 || problem(action.text))
      await escalate(v, action.score + '/5 · ' + (action.text || 'Please follow up with me.'))
    await update(db, b, v)
    await logAction(db, b, 'client', 'Submitted job feedback', v.id)
  }
  return {
    optedOut,
    feedback: visible().map((v) => ({ id: v.id, label: v.label, review: !!v.review })),
  }
}
