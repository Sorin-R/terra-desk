import { parseEnv } from 'node:util'
import { sample } from './fixtures.ts'
import { pool } from '../packages/database/runtime.ts'
import { qualify } from '../packages/workflows/run.ts'
const chunks: Buffer[] = []
for await (const chunk of process.stdin) chunks.push(chunk)
const key = parseEnv(
  Buffer.concat(chunks)
    .toString()
    .replace(/^\uFEFF/, ''),
).ANTHROPIC_API_KEY?.trim()
if (!key || !/^sk-ant-[\w-]{24,}$/.test(key)) throw Error('Anthropic key unavailable')
const {
  rows: [event],
} = await pool.query("SELECT id FROM inbox_events WHERE source='form' AND source_key=$1", [
  sample.submissionId,
])
if (!event) throw Error('Seed the form sample before running the probe')
const expected = {
  name: sample.firstName + ' ' + sample.lastName,
  email: sample.email,
  subject: sample.service!,
  details: sample.details,
  flags: [],
  budget: sample.budget!,
  timeline: sample.timeline!,
  company: sample.company!,
}
try {
  if (!(await qualify({ id: event.id, expected, key })))
    throw Error('Expected an unreviewed Orchard Studio sample at revision 1')
  console.log('PASS Claude response validated. Review the new draft in Enquiries.')
} finally {
  await pool.end()
}
