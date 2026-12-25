import type { FastifyInstance } from 'fastify'
import type { PoolClient } from 'pg'
import { transaction } from '../../packages/database/runtime.ts'
import { open, seal } from '../../packages/database/shadow.ts'
import {
  emptyCard,
  setupInput,
  setupProgress,
  missingSteps,
  type Setup,
  type Readiness,
} from '../../packages/contracts/setup.ts'
import { current } from './agent.ts'
import { businessOf, reserveBusinessName } from './business.ts'
import { primaryIds } from './accounts.ts'
import { trial } from './deployment.ts'

function fail(message: string, statusCode: number): never {
  throw Object.assign(Error(message), { review: true, statusCode })
}

async function readiness(db: PoolClient, business: string): Promise<Readiness> {
  const primary = primaryIds()
  const linked = Object.entries(primary)
    .filter(([id, value]) => id !== 'email' && Boolean(value))
    .map(([id]) => id)
  const {
    rows: [row],
  } = await db.query<Readiness>(
    `
    WITH enabled AS (
      SELECT id,channel FROM desk_accounts
      WHERE business=$1 AND active AND (
        (id='email' AND EXISTS (SELECT 1 FROM shadow_watch WHERE last_ok IS NOT NULL))
        OR id=ANY($2::text[])
        OR id NOT IN ('email','messenger','whatsapp','instagram')
      )
    )
    SELECT count(*)::int channels,
      EXISTS(SELECT 1 FROM enabled WHERE channel='email') mailbox,
      EXISTS(SELECT 1 FROM terra_forms.links l JOIN enabled e ON e.id=l.account
        JOIN terra_forms.forms f ON f.business=l.business AND f.link=l.link
        WHERE l.business=$1 AND f.published IS NOT NULL) form
    FROM enabled`,
    [business, linked],
  )
  if (!row) fail('Cannot check the connected accounts.', 503)
  return row
}

export function setupRoutes(app: FastifyInstance) {
  const path = '/v1/agent/setup'
  app.get(path, async (req): Promise<Setup> => {
    if (trial) fail('Trial setup stays in this tab.', 403)
    const id = businessOf(req)
    return transaction(async (db) => {
      await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY')
      const { config, revision: settingsRevision } = await current(db, false, id)
      const {
        rows: [row],
      } = await db.query<{ revision: number; payload: Buffer }>(
        'SELECT revision,payload FROM desk_setup WHERE business=$1',
        [id],
      )
      const progress = row
        ? setupProgress.parse(open(row.payload, 'setup:' + id))
        : { card: emptyCard, step: 0, checked: [], finished: false }
      const ready = await readiness(db, id)
      return {
        ...progress,
        revision: row?.revision ?? 0,
        settingsRevision,
        name: config.business,
        days: config.sales.days,
        finished: progress.finished && !missingSteps(progress.checked, ready).length,
        readiness: ready,
      }
    })
  })

  app.post(path, { bodyLimit: 56000 }, async (req) => {
    if (trial) fail('Trial setup stays in this tab.', 403)
    const parsed = setupInput.safeParse(req.body)
    if (!parsed.success)
      fail('Check the business name, contact details, logo and reminder days.', 422)
    const id = businessOf(req)
    const { name, days, revision, settingsRevision, ...progress } = parsed.data
    return transaction(async (db) => {
      const old = await current(db, true, id)
      const changed = 'Setup changed in another tab. Reload the saved version before continuing.'
      if (old.revision !== settingsRevision) fail(changed, 409)
      const ready = await readiness(db, id)
      if (
        progress.finished &&
        (progress.step !== 5 || missingSteps(progress.checked, ready).length)
      )
        fail('Check the connected channels, form choice and the outstanding confirmations.', 422)
      const payload = seal(progress, 'setup:' + id)
      const saved =
        revision === 0
          ? await db.query(
              'INSERT INTO desk_setup(business,payload) VALUES($1,$2) ON CONFLICT DO NOTHING',
              [id, payload],
            )
          : await db.query(
              'UPDATE desk_setup SET payload=$2,revision=revision+1 WHERE business=$1 AND revision=$3',
              [id, payload, revision],
            )
      if (!saved.rowCount) fail(changed, 409)
      const renamed = old.config.business !== name
      if (renamed) {
        await reserveBusinessName(db, id, name)
        await db.query('UPDATE businesses SET name=$2 WHERE id=$1', [id, name])
      }
      const updated = renamed || days !== old.config.sales.days
      if (updated) {
        const config = { ...old.config, business: name, sales: { ...old.config.sales, days } }
        if (id === 'main')
          await db.query('UPDATE agent_config SET payload=$1,revision=revision+1', [
            seal(config, 'agent-settings'),
          ])
        else
          await db.query('UPDATE businesses SET payload=$2,revision=revision+1 WHERE id=$1', [
            id,
            seal(config, 'agent-settings:' + id),
          ])
      }
      return {
        revision: revision + 1,
        settingsRevision: old.revision + Number(updated),
        readiness: ready,
      }
    })
  })
}
