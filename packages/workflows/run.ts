import { randomUUID } from 'node:crypto'
import type { Enquiry } from '../contracts/index.ts'
import { decrypt, encrypt, hash } from '../database/capture.ts'
import { insertDraft } from '../database/draft.ts'
import { log, transaction } from '../database/runtime.ts'
import { catalogue } from '../../catalogues/services.ts'
import { promptVersion, prompt } from '../../prompts/lead-v1.ts'
import { guard, evidence, localScope, validateScope } from './qualification.ts'
import type { Meter } from '../agents/claude.ts'

const testModel = 'claude-sonnet-4-6'
const cap = 0.4 // USD per explicit synthetic probe. Never retry paid attempts automatically.
type Probe = { key: string; id: string; expected: Enquiry }
export async function qualify(probe?: Probe) {
  const run = randomUUID()
  const task = await transaction(async (db) => {
    // A crashed local run can be retried. Hold uncertain paid attempts for reconciliation.
    const stale = await db.query(`UPDATE usage_events SET status='interrupted',finished=now()
 WHERE status='running' AND started<now()-interval '3 minutes' RETURNING id,provider`)
    for (const s of stale.rows)
      await db.query(
        `UPDATE lead_reviews SET state=CASE WHEN $2='claude' THEN 'failed' ELSE 'queued' END,
 error='interrupted' WHERE active_run=$1 AND state='running'`,
        [s.id, s.provider],
      )
    const {
      rows: [row],
    } = await db.query(
      `SELECT r.*,e.source_key,e.source,e.payload FROM lead_reviews r JOIN inbox_events e ON e.id=r.case_id
 WHERE ${probe ? "r.case_id=$1 AND r.state='ready' AND r.revision=1 AND NOT EXISTS(SELECT 1 FROM review_actions WHERE case_id=r.case_id)" : "r.state='queued' AND r.available<=now()"}
 ORDER BY r.created LIMIT 1 FOR UPDATE OF r SKIP LOCKED`,
      probe ? [probe.id] : [],
    )
    if (!row) return false
    const info: Enquiry = JSON.parse(decrypt(row.payload, row.source + ':' + row.source_key))
    if (probe) {
      if (row.source !== 'form' || JSON.stringify(info) !== JSON.stringify(probe.expected))
        throw Error('fixture_mismatch')
      const {
        rows: [sums],
      } = await db.query(
        `SELECT count(*) FILTER(WHERE case_id=$1) as attempts,coalesce(sum(coalesce(cost_usd,reserved_usd)),0) as spent FROM usage_events WHERE provider='claude' AND started>=now()-interval '24 hours'`,
        [probe.id],
      )
      if (Number(sums.attempts) || Number(sums.spent) + cap > 1) throw Error('probe_cap')
    }
    const id: string = row.case_id
    await db.query(
      "UPDATE lead_reviews SET state='running',active_run=$2,attempt=attempt+1,error=NULL WHERE case_id=$1",
      [id, run],
    )
    const provider = probe ? 'claude' : 'local'
    await db.query(
      `INSERT INTO usage_events(id,case_id,provider,model,prompt,catalogue,schema_version,reserved_usd) VALUES($1,$2,$3,$4,$5,$6,'LeadScope.v1',$7)`,
      [
        run,
        id,
        provider,
        probe ? testModel : 'rules.v1',
        probe ? promptVersion + '@' + hash(prompt).slice(0, 10) : 'rules.v1',
        catalogue,
        probe ? cap : 0,
      ],
    )
    return { id, info, revision: Number(row.revision), attempt: Number(row.attempt) + 1, provider }
  })
  if (!task) return false
  const { id, info, revision, attempt, provider } = task
  let meter: Meter | undefined = probe
    ? undefined
    : { input: 0, output: 0, read: 0, write: 0, usd: 0 }
  const metrics = () => [meter?.input, meter?.output, meter?.read, meter?.write, meter?.usd]
  try {
    const spans = evidence(info)
    const route = guard(info)
    const raw =
      probe && !route
        ? await (
            await import('../agents/claude.ts')
          ).extract(spans, { key: probe.key, model: testModel, cap }, (m) => (meter = m))
        : localScope(spans, route)
    const result = validateScope(raw, spans)
    if (probe && (result.scope.route !== 'lead' || !meter)) throw Error('model_result')
    await transaction(async (db) => {
      const lock = await db.query(
        "SELECT 1 FROM lead_reviews WHERE case_id=$1 AND active_run=$2 AND state='running' FOR UPDATE",
        [id, run],
      )
      if (!lock.rowCount) throw Error('lost_lease')
      await db.query("UPDATE lead_reviews SET state='held',scope=$2 WHERE case_id=$1", [
        id,
        encrypt(JSON.stringify(result), id),
      ])
      if (result.scope.route === 'lead') {
        const greeting =
          info.name
            .split(/\s+/)[0]
            ?.replace(/[^\p{L}'-]/gu, '')
            .slice(0, 48) || 'there'
        await insertDraft(
          db,
          id,
          revision + 1,
          {
            to: info.email,
            subject: 'Re: ' + info.subject.replace(/[\r\n\0]/g, ' ').slice(0, 200),
            body:
              'Hi ' + greeting + ',\n\n' + result.scope.draft + '\n\nKind regards,\nExample Studio',
          },
          probe ? 'Claude' : 'Local rules',
        )
      }
      await db.query(
        "UPDATE usage_events SET status='completed',finished=now(),input_tokens=$2,output_tokens=$3,cache_read=$4,cache_write=$5,cost_usd=$6 WHERE id=$1",
        [run, ...metrics()],
      )
    })
    log.info({ id, run, provider, route: result.scope.route, usd: meter?.usd }, 'lead.qualified')
    return true
  } catch (e) {
    const error =
      e instanceof Error &&
      [
        'model_result',
        'unsafe_output',
        'tool_policy',
        'unsupported_evidence',
        'inconsistent_facts',
        'incomplete_result',
      ].includes(e.message)
        ? e.message
        : 'qualification_failed'
    await transaction(async (db) => {
      await db.query(
        "UPDATE usage_events SET status='failed',finished=now(),input_tokens=$2,output_tokens=$3,cache_read=$4,cache_write=$5,cost_usd=$6 WHERE id=$1",
        [run, ...metrics()],
      )
      await db.query(
        `UPDATE lead_reviews SET state=$3,error=$4,available=now()+$5*interval '1 second' WHERE case_id=$1 AND active_run=$2 AND state='running'`,
        [id, run, probe ? 'ready' : attempt >= 5 ? 'failed' : 'queued', error, 15 * 2 ** attempt],
      )
    })
    log.warn({ id, run, error }, 'qualification.failed')
    if (probe) throw Error(error)
    return true
  }
}
