import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import type { FastifyInstance } from 'fastify'
import { pool } from '../../packages/database/runtime.ts'
import {
  monitorSample,
  type MonitorSample,
  type HealthResponse,
  type ChannelState,
} from '../../packages/contracts/health.ts'
import { businessOf } from './business.ts'
import { live, preparing, trial } from './deployment.ts'

export async function readMonitor(
  file = '/run/desk-health/status.json',
): Promise<MonitorSample | null> {
  try {
    const handle = await open(
      file,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    )
    try {
      const stat = await handle.stat()
      if (!stat.isFile() || stat.size < 2 || stat.size > 2048) return null
      const raw = Buffer.alloc(stat.size)
      if ((await handle.read(raw)).bytesRead !== stat.size) return null
      return monitorSample.parse(JSON.parse(raw.toString('utf8')))
    } finally {
      await handle.close()
    }
  } catch {
    return null
  }
}

type Signal = {
  channel: 'email' | 'whatsapp'
  primary: boolean
  status: string | null
  checked: Date | null
  configured: boolean
  verified: boolean
  received: boolean
  issue: boolean
}

export function channelSummary(rows: Signal[], now: number): ChannelState {
  if (!rows.length) return 'unconfigured'
  const states = rows.map((row): ChannelState => {
    if (row.issue || row.status === 'permissions') return 'attention'
    if (row.channel === 'whatsapp' && row.primary && !row.configured) return 'unconfigured'
    if (!row.checked) return 'waiting'
    const age = now - row.checked.getTime()
    if (
      !Number.isFinite(age) ||
      age < -30000 ||
      (age > (row.primary && row.channel === 'whatsapp' ? 30000 : 120000) &&
        (row.channel === 'email' || row.primary))
    )
      return 'stale'
    if (row.channel === 'email') {
      if (row.status === 'unconfigured') return 'unconfigured'
      return row.status === 'online' ? 'collecting' : 'attention'
    }
    if (row.received || row.status === 'received') return 'received'
    return row.verified ? 'verified' : 'waiting'
  })
  // If one active account needs attention, a second healthy one cannot hide it.
  const order: ChannelState[] = [
    'attention',
    'stale',
    'waiting',
    'collecting',
    'verified',
    'received',
  ]
  return order.find((s) => states.includes(s)) ?? 'unconfigured'
}

export function healthRoutes(app: FastifyInstance) {
  app.get('/v1/agent/health', async (req, res): Promise<HealthResponse> => {
    res.header('Cache-Control', 'private, no-store')
    const business = businessOf(req)
    const mode = trial ? 'trial' : preparing ? 'preparation' : live ? 'live' : 'standalone'
    const paused = trial || preparing
    // No identities, settings, provider responses or message content leave this query.
    const signals = paused
      ? []
      : (
          await pool.query<Signal>(
            `
      SELECT a.channel, a.id IN ('email','whatsapp') AS "primary",
        CASE WHEN a.id='email' THEN s.status ELSE a.status END AS status,
        CASE WHEN a.id='email' THEN s.checked WHEN a.id='whatsapp' THEN m.checked ELSE a.checked END AS checked,
        m.account_hash IS NOT NULL AS configured, m.verified IS NOT NULL AS verified,
        m.received IS NOT NULL AS received, m.issue IS NOT NULL AS issue
      FROM desk_accounts a
      LEFT JOIN shadow_watch s ON a.id='email'
      LEFT JOIN meta_watch m ON a.id='whatsapp' AND m.channel='whatsapp'
      WHERE a.business=$1 AND a.active AND a.channel IN ('email','whatsapp')`,
            [business],
          )
        ).rows
    if (paused) await pool.query('SELECT 1')
    const now = Date.now()
    const channel = (name: Signal['channel']) =>
      paused
        ? 'paused'
        : channelSummary(
            signals.filter((s) => s.channel === name),
            now,
          )
    return {
      now: Math.floor(now / 1000),
      mode,
      email: channel('email'),
      whatsapp: channel('whatsapp'),
      monitor: live ? await readMonitor() : null,
    }
  })
}
