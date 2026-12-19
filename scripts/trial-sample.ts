import { pool, role } from '../packages/database/runtime.ts'
import { seal, fingerprint } from '../packages/database/shadow.ts'
import type { ShadowContent } from '../packages/contracts/shadow.ts'
import type { Result } from '../packages/contracts/agent.ts'

if (process.env.DESK_TRIAL !== '1' || (role !== 'shadow' && role !== 'api'))
  throw Error('Trial only')
const id = 'abf8ae0f-9f9e-41be-8835-02e8d17d4a15'
const content: ShadowContent = {
  source: {
    name: 'Alex Morgan',
    email: 'alex@orchard.example',
    company: 'Orchard Studio',
    subject: 'Sample · Website for pottery classes',
    flags: [],
    details:
      'Can you build a booking website for our pottery classes? Our budget is £4,000 and we would like to launch in six weeks.',
  },
  brief: 'Booking website for Orchard Studio',
  route: 'lead',
  draft: '',
}
const result: Result = {
  category: 'lead',
  product: 'web',
  productName: 'Website development',
  confidence: 'high',
  reason: 'A prospective customer asks for a booking website and gives a budget and launch target.',
  next: 'Confirm class sizes and payment requirements.',
  advice: 'Ask how the studio manages bookings today.',
  requirements: 'Website with class bookings',
  timeline: 'Six weeks',
  budget: '£4,000',
  meeting: '',
  evidence: 'Can you build a booking website for our pottery classes?',
  score: 90,
  points: {},
  engine: 'Trial example',
  skills: [],
  tokens: 0,
  cost: 0,
}
try {
  if (role === 'shadow') {
    await pool.query(
      `INSERT INTO shadow_enquiries(id,fingerprint,channel,folder,validity,uid,received,due,eligible,payload)
      VALUES ($1,$2,'email','Trial','1',1,now(),now()+interval '1 day',false,$3) ON CONFLICT(id) DO NOTHING`,
      [id, fingerprint('trial:' + id), seal(content, id)],
    )
  } else {
    await pool.query(
      `INSERT INTO agent_tasks(id,channel,mode,finished,revision,category,result)
      SELECT id,'email','shadow',now(),0,'lead',$2 FROM shadow_enquiries WHERE id=$1 AND folder='Trial'
      ON CONFLICT(id) DO NOTHING`,
      [id, seal(result, 'agent:' + id)],
    )
  }
} finally {
  await pool.end()
}
