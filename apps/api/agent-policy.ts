import type { PoolClient } from 'pg'
import { randomUUID } from 'node:crypto'
import { transaction, pool } from '../../packages/database/runtime.ts'
import type { Tool, PeopleView } from '../../packages/contracts/people.ts'

// Dollar amounts in integer millionths. Bound the request size in structured().
// Reserve ten cents before any provider call. Missing usage remains fully charged.
export const reserve = 100000
export async function lockBudget(db: PoolClient, business: string) {
  await db.query("SELECT pg_advisory_xact_lock(hashtext('desk:ai'),hashtext($1))", [business])
}
export async function budget(db: PoolClient, business: string) {
  const policy: PeopleView['policy'] =
    (await db.query('SELECT agent,tools,cap FROM agent_policy WHERE business=$1', [business]))
      .rows[0] ?? null
  const spent = Number(
    (
      await db.query(
        `SELECT coalesce(sum(micro_usd),0) total FROM agent_usage
   WHERE business=$1 AND recorded>=date_trunc('month',statement_timestamp(),'UTC')`,
        [business],
      )
    ).rows[0].total,
  )
  return { policy, spent }
}
export async function runTool<T extends { cost: number | null }>(
  business: string,
  tool: Tool,
  source: string,
  run: () => Promise<T>,
): Promise<T> {
  const id = randomUUID()
  const block = await transaction(async (db) => {
    await lockBudget(db, business)
    const { policy, spent } = await budget(db, business)
    const reason = (
      policy ? !policy.tools.includes(tool) : tool === 'telegram' || tool === 'transcribe'
    )
      ? 'Tool disabled'
      : policy && spent + reserve > policy.cap * 10000
        ? 'Budget limit'
        : ''
    await db.query(
      `INSERT INTO agent_usage(id,business,agent,tool,source,recorded,state,micro_usd)
    VALUES($1,$2,$3,$4,$5,statement_timestamp(),$6,$7)`,
      [
        id,
        business,
        policy?.agent ?? 'Desk',
        tool,
        source,
        reason || 'Reserved',
        reason ? 0 : reserve,
      ],
    )
    return reason
  })
  if (block)
    throw Object.assign(Error(block + '. Check the business AI policy.'), {
      statusCode: 403,
      review: true,
    })
  try {
    const output = await run()
    const amount = output.cost === null ? reserve : Math.ceil(output.cost * 1e6)
    if (!Number.isSafeInteger(amount) || amount < 0 || amount > reserve)
      throw Error('Invalid usage')
    await pool.query('UPDATE agent_usage SET state=$2,micro_usd=$3 WHERE id=$1', [
      id,
      output.cost === null ? 'Usage unknown' : 'Completed',
      amount,
    ])
    return output
  } catch (error) {
    await pool.query("UPDATE agent_usage SET state='Unconfirmed' WHERE id=$1", [id])
    throw error
  }
}
