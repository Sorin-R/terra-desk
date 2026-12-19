import { pool } from './runtime.ts'
import { open } from './shadow.ts'
import type { Credentials } from '../contracts/accounts.ts'
import type { ShadowConfig } from '../contracts/shadow.ts'
import { mailbox } from '../contracts/shadow.ts'
export type Saved = Credentials & { start?: ShadowConfig }
export async function extraAccounts(mail: boolean, id?: string) {
  const { rows } = await pool.query(
    'SELECT a.*,k.payload FROM desk_accounts a JOIN account_keys k ON a.id=k.account WHERE k.mail=$1 AND a.active AND ($2::text IS NULL OR a.id=$2)',
    [mail, id ?? null],
  )
  return rows.map((r) => {
    const c: Saved = open(r.payload, 'account:' + r.id)
    if (c.address !== r.address || c.business !== r.business || c.provider !== r.provider)
      throw Error('Account mismatch')
    return { ...c, id: r.id as string }
  })
}
export async function sendingAccount(id: string) {
  if (id === 'email') return null
  const [c] = await extraAccounts(true, id)
  if (!c) throw Error('This sending account is unavailable')
  return c
}
export async function fromAddress(id: string, db: Pick<typeof pool, 'query'> = pool) {
  if (id === 'email') return mailbox
  const { rows } = await db.query(
    "SELECT address FROM desk_accounts WHERE id=$1 AND channel='email' AND active",
    [id],
  )
  if (!rows[0])
    throw Object.assign(Error('Mailbox unavailable. Check Accounts.'), {
      statusCode: 409,
      review: true,
    })
  return rows[0].address as string
}
export async function businessFor(id: string, db: Pick<typeof pool, 'query'> = pool) {
  const { rows } = await db.query(
    'SELECT business FROM desk_accounts WHERE id=(SELECT account FROM shadow_enquiries WHERE id=$1 UNION SELECT account FROM filter_pending WHERE id=$1)',
    [id],
  )
  if (!rows[0])
    throw Object.assign(Error('Message no longer available.'), { statusCode: 404, review: true })
  return rows[0].business as string
}
