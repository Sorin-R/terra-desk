import type { FastifyInstance } from 'fastify'
import { seal } from '../../packages/database/shadow.ts'
import { transaction } from '../../packages/database/runtime.ts'
import { businessOf } from './business.ts'
import {
  dailyCommand,
  dailyPath,
  instant,
  permitted,
  chaseable,
  reminder,
  type Kind,
} from '../../packages/contracts/today.ts'
import { access } from './people.ts'
import { staffFor, logAction, deny } from './team.ts'
import { priorities } from './priorities.ts'
import { dailyBilling } from './billing.ts'
import { connectBot, manageBot, startPolling } from './telegram.ts'

export function dailyRoutes(app: FastifyInstance, enabled: boolean) {
  if (enabled) startPolling(app)
  app.get(dailyPath, async (req) =>
    transaction(async (db) => {
      const business = businessOf(req)
      const role = await access(db, req, business)
      return priorities(db, business, role, staffFor(req)?.member ?? 'owner', enabled)
    }),
  )
  app.post(dailyPath, async (req) => {
    const action =
      dailyCommand.safeParse(req.body).data ??
      deny('Check the details and enter a valid, unambiguous UK time.', 400)
    const business = businessOf(req)
    if (action.op === 'connect') {
      if (!enabled || staffFor(req)) deny()
      return connectBot(business, action.token)
    }
    return transaction(async (db) => {
      await db.query("SELECT pg_advisory_xact_lock(hashtext('today'),hashtext($1))", [business])
      const role = await access(db, req, business)
      const actor = staffFor(req)?.member ?? 'owner'
      if (role !== 'owner' && action.op !== 'snooze' && action.op !== 'complete') deny()
      if (action.op === 'pair' || action.op === 'revoke') {
        if (!enabled) deny()
        return manageBot(db, business, action)
      }
      const data = await priorities(db, business, role, actor, enabled)
      function validateOwner(id: string, kind: Kind) {
        if (id === 'owner') return null
        if (!data.team.some((m) => m.id === id && permitted(m.role, kind)))
          deny('Choose an active colleague with access to this type of work.', 409)
        return id
      }
      if (action.op === 'cancel' || action.op === 'confirm') {
        const removed = await db.query(
          'DELETE FROM daily_proposals WHERE business=$1 AND id=$2 AND expires>now()',
          [business, action.request],
        )
        if (!removed.rowCount) deny('This suggestion was already handled or expired.', 409)
        if (action.op === 'cancel') return {}
      }
      if (action.op === 'add' || action.op === 'confirm') {
        const id = 'task:' + action.request
        if (action.person && !data.people.some((p) => p.id === action.person)) deny()
        const inserted = await db.query(
          'INSERT INTO daily_items(business,id,payload,owner_id,due) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',
          [
            business,
            id,
            seal(
              { person: action.person, text: action.text, kind: action.kind },
              'task:' + business + ':' + id,
            ),
            validateOwner(action.owner, action.kind),
            new Date(instant(action.due)!),
          ],
        )
        if (inserted.rowCount)
          await logAction(
            db,
            business,
            actor,
            action.op === 'confirm' ? 'Confirmed Telegram suggestion' : 'Added ' + action.kind,
            id,
          )
        return { id }
      }
      const item =
        data.items.find((i) => i.id === action.id) ??
        deny('Item no longer available. Refresh Today.', 409)
      if (action.version !== item.version)
        deny('This item changed. Refresh before trying again.', 409)
      const now = Date.now()
      if (action.op === 'review') {
        if (!item.mode || !chaseable(item, now) || item.balance !== action.balance)
          deny('This reminder is on hold or the balance changed.', 409)
        const id = item.id.slice(item.mode.length + 1)
        const fresh = await dailyBilling(db, business, item.mode, id)
        const bill = fresh.bills.find((b) => b.id === id)
        const draft = bill && bill.remaining === action.balance ? reminder(bill, Date.now()) : null
        if (!draft)
          return { notice: 'Stripe has changed or the invoice is on hold. No reminder approved.' }
        await logAction(db, business, actor, 'Approved internal invoice draft', item.id)
        return { draft }
      }
      if (action.op === 'hold') {
        if (
          item.kind !== 'Invoice' ||
          (action.reason === 'promise' && (!action.until || instant(action.until)! <= now))
        )
          deny('Choose a future promise date.', 400)
        item.hold = action.reason
        item.promise = action.reason === 'promise' ? instant(action.until!)! : 0
      } else if (action.op === 'snooze') {
        if (action.until && instant(action.until)! <= now) deny('Choose a future time.', 400)
        item.snooze = action.until ? instant(action.until)! : 0
      } else if (action.op === 'change') {
        item.owner = action.owner
        item.due = instant(action.due)!
      } else {
        if (item.kind === 'Invoice') deny('Outstanding invoices are cleared by Stripe.', 409)
        item.done = true
      }
      await db.query(
        `INSERT INTO daily_items(business,id,owner_id,due,snooze,done,hold,promise)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(business,id) DO UPDATE SET
 owner_id=excluded.owner_id,due=excluded.due,snooze=excluded.snooze,done=excluded.done,hold=excluded.hold,promise=excluded.promise,version=daily_items.version+1`,
        [
          business,
          item.id,
          actor === 'owner' ? validateOwner(item.owner, item.kind) : actor,
          new Date(item.due),
          item.snooze ? new Date(item.snooze) : null,
          item.done,
          item.hold,
          item.promise ? new Date(item.promise) : null,
        ],
      )
      await logAction(
        db,
        business,
        actor,
        'Today · ' + action.op + (action.op === 'hold' ? ' · ' + (item.hold ?? 'cleared') : ''),
        item.id,
      )
      return {}
    })
  })
}
