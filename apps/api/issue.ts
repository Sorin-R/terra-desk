import { randomBytes } from 'node:crypto'
import { pool } from '../../packages/database/runtime.ts'
import { hash } from '../../packages/database/capture.ts'
const code = randomBytes(12).toString('base64url')
await pool.query('DELETE FROM access_codes WHERE expires<=now()')
await pool.query("INSERT INTO access_codes VALUES($1,now()+interval '5 minutes')", [hash(code)])
console.log(code)
await pool.end()
