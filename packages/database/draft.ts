import type { PoolClient } from 'pg'
import { encrypt, hash } from './capture.ts'
import { draftSchema, sender, type Draft } from '../contracts/review.ts'
export function digest(id: string, revision: number, input: Draft) {
  const { to, subject, body } = draftSchema.parse(input)
  return hash(JSON.stringify(['mailpit.v1', id, revision, sender, to, subject, body]))
}
export async function insertDraft(
  db: PoolClient,
  id: string,
  revision: number,
  draft: Draft,
  actor: string,
) {
  const clean = draftSchema.parse(draft)
  const value = digest(id, revision, clean)
  await db.query(
    'INSERT INTO lead_drafts(case_id,revision,digest,actor,payload) VALUES($1,$2,$3,$4,$5)',
    [id, revision, value, actor, encrypt(JSON.stringify(clean), value)],
  )
  await db.query(
    "UPDATE lead_reviews SET revision=$2,revision_hash=$3,state='ready' WHERE case_id=$1",
    [id, revision, value],
  )
  return value
}
