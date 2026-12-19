import { readFileSync } from 'node:fs'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { PgBoss } from 'pg-boss'
import pg from 'pg'
const password = (role: string) => readFileSync('/secrets/' + role + '/password', 'utf8')
const options = { host: 'db', database: 'desk', user: 'postgres', password: password('admin') }
const pool = new pg.Pool(options)
const boss = new PgBoss({ ...options, schedule: false, supervise: false })
try {
  for (const role of ['api', 'intake', 'worker', 'qualifier', 'dispatcher', 'shadow', 'meta']) {
    if (!(await pool.query('SELECT 1 FROM pg_roles WHERE rolname=$1', [role])).rowCount) {
      const secret = password(role)
      if (!/^[a-f0-9]{64}$/.test(secret)) throw Error('Invalid generated key')
      await pool.query('CREATE ROLE ' + role + " LOGIN PASSWORD '" + secret + "'")
    }
  }
  await migrate(drizzle(pool), { migrationsFolder: 'packages/database/migrations' })
  await boss.start()
  await boss.createQueue('intake-dead')
  await boss.createQueue('capture', {
    deadLetter: 'intake-dead',
    retryLimit: 4,
    retryDelay: 15,
    retryBackoff: true,
    expireInSeconds: 30,
  })
  await pool.query(`GRANT USAGE ON SCHEMA pgboss TO api,intake,worker;
 GRANT SELECT ON ALL TABLES IN SCHEMA pgboss TO api,intake;
 GRANT INSERT ON pgboss.job,pgboss.job_common TO api,intake;
 GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA pgboss TO worker;
 GRANT USAGE ON ALL SEQUENCES IN SCHEMA pgboss TO worker;`)
} finally {
  await boss.stop()
  await pool.end()
}
