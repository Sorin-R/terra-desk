import { z } from 'zod'

const time = z.int().positive()
const fault = z.enum([
  'api',
  'db',
  'hostinger',
  'sent-sync',
  'pilot-reply',
  'meta',
  'archive',
  'disk',
  'https',
])
export const monitorSample = z.strictObject({
  checkedAt: time,
  freeKiB: z.int().nonnegative(),
  backupAt: time.nullable(),
  copyAt: time.nullable(),
  failed: z.array(fault).max(9),
})
export type MonitorSample = z.infer<typeof monitorSample>
export const channelState = z.enum([
  'paused',
  'unconfigured',
  'waiting',
  'collecting',
  'verified',
  'received',
  'attention',
  'stale',
])
export const healthResponse = z.strictObject({
  now: time,
  mode: z.enum(['trial', 'preparation', 'live', 'standalone']),
  email: channelState,
  whatsapp: channelState,
  monitor: monitorSample.nullable(),
})
export type HealthResponse = z.infer<typeof healthResponse>
export type ChannelState = z.infer<typeof channelState>

// A snapshot is only evidence for the last check. Never promote an expired
// check or a receipt for an earlier archive to a current success.
export function monitorState(sample: MonitorSample | null, now: number) {
  if (!sample) return { status: 'missing' } as const
  if (sample.checkedAt > now + 30 || now - sample.checkedAt >= 900)
    return { status: 'stale' } as const
  const { backupAt, copyAt, checkedAt, failed, freeKiB } = sample
  const backup =
    !failed.includes('archive') &&
    backupAt !== null &&
    backupAt <= checkedAt &&
    now - backupAt < 30 * 3600
  const copied = backup && copyAt !== null && copyAt >= backupAt && copyAt <= checkedAt
  const disk = !failed.includes('disk') && freeKiB > 5 * 1024 * 1024
  return { status: 'current', backup, copied, disk, sample } as const
}
