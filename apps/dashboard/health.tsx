import { useQuery } from '@tanstack/react-query'
import { Activity, AlertCircle, CheckCircle2, CircleDashed, RefreshCw } from 'lucide-react'
import {
  healthResponse,
  monitorState,
  type ChannelState,
  type HealthResponse,
} from '../../packages/contracts/health.ts'
import { activeBusiness, businessFetch } from './business.ts'
import { UpdateSettings, type useUpdates } from './updates.tsx'
import './health.css'

type Tone = 'ok' | 'warning' | 'unknown'
type Reading = [name: string, state: string, detail: string, tone: Tone]
const display = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/London',
})
const at = (seconds: number) => display.format(seconds * 1000)
const channelLabels: Record<ChannelState, [string, string, Tone]> = {
  paused: ['Paused', 'Live connections are disabled in this workspace.', 'unknown'],
  unconfigured: [
    'Not connected',
    'Connect an account in Settings if you use this channel.',
    'unknown',
  ],
  waiting: [
    'Awaiting evidence',
    'Check account settings and test with an account you control.',
    'unknown',
  ],
  collecting: [
    'Collecting',
    'The mailbox reader reported a successful check within two minutes.',
    'ok',
  ],
  verified: ['Webhook verified', 'The callback was verified. Check delivery separately.', 'ok'],
  received: [
    'Activity recorded',
    'Desk has received a message. This does not confirm outbound delivery.',
    'ok',
  ],
  attention: ['Check account', 'Review sign-in, permissions and connection settings.', 'warning'],
  stale: [
    'Check overdue',
    'The channel reader has stopped reporting. Check the service.',
    'warning',
  ],
}

function Group({ title, readings }: { title: string; readings: Reading[] }) {
  return (
    <section className="card health-group">
      <h3>{title}</h3>
      <dl>
        {readings.map(([name, state, detail, tone]) => {
          const Icon =
            tone === 'ok' ? CheckCircle2 : tone === 'warning' ? AlertCircle : CircleDashed
          return (
            <div key={name}>
              <dt>{name}</dt>
              <dd>
                <span className={'health-badge health-' + tone}>
                  <Icon size={14} aria-hidden />
                  {state}
                </span>
                <p>{detail}</p>
              </dd>
            </div>
          )
        })}
      </dl>
    </section>
  )
}

function Snapshot({ data, business }: { data: HealthResponse; business: string }) {
  const current = monitorState(data.monitor, data.now)
  const monitor = current.status === 'current' ? current : null
  const unavailable = current.status === 'stale' ? 'Check overdue' : 'Not reported'
  const blank = (name: string): Reading => [
    name,
    unavailable,
    current.status === 'stale'
      ? 'Check the monitor timer on the server.'
      : 'Requires a live server monitor.',
    current.status === 'stale' ? 'warning' : 'unknown',
  ]
  const services: Reading[] = [
    ['Application', 'Responding', 'Desk answered this signed-in request.', 'ok'],
    ['Database', 'Connected', 'The database query succeeded.', 'ok'],
  ]
  const recovery: Reading[] = []
  if (monitor) {
    const { sample, backup, copied, disk } = monitor
    const { failed, freeKiB, backupAt, copyAt } = sample
    const workers = {
      api: 'application',
      db: 'database',
      hostinger: 'email',
      'sent-sync': 'sent mail',
      'pilot-reply': 'replies',
      meta: 'social channels',
    }
    const problems = failed.flatMap((k) =>
      k === 'archive' || k === 'disk' || k === 'https' ? [] : [workers[k]],
    )
    services.push(
      [
        'Server services',
        problems.length ? 'Check services' : '6 of 6 healthy',
        problems.length
          ? 'Check ' + problems.join(', ') + ' on the server.'
          : 'All six containers passed the monitor check.',
        problems.length ? 'warning' : 'ok',
      ],
      [
        'HTTPS',
        failed.includes('https') ? 'Check failed' : 'Reachable',
        'The monitor checks the public health address.',
        failed.includes('https') ? 'warning' : 'ok',
      ],
    )
    recovery.push(
      [
        'Encrypted backup',
        backup ? 'Verified' : 'Check backup',
        backup && backupAt
          ? 'Restore and checksum verified ' + at(backupAt) + '.'
          : 'Check the scheduled backup, restore log and checksum. The archive must be under 30 hours old.',
        backup ? 'ok' : 'warning',
      ],
      [
        'Off-server copy',
        copied ? 'Confirmed' : 'Unconfirmed',
        copied && copyAt
          ? 'The copy client confirmed the latest archive ' + at(copyAt) + '.'
          : 'No matching receipt for a current verified backup. Check the copy client.',
        copied ? 'ok' : 'unknown',
      ],
      [
        'Disk space',
        (freeKiB / 1048576).toFixed(1) + ' GiB free',
        disk
          ? 'On the server backup volume.'
          : 'Check the backup volume. Keep more than 5 GiB free.',
        disk ? 'ok' : 'warning',
      ],
    )
  } else {
    services.push(blank('Server services'), blank('HTTPS'))
    recovery.push(blank('Encrypted backup'), blank('Off-server copy'), blank('Disk space'))
  }
  return (
    <>
      <p className="health-time">
        Desk checked {at(data.now)} · UK time
        {data.monitor && <> · Monitor last ran {at(data.monitor.checkedAt)}</>}
      </p>
      {!monitor && (
        <p className="health-notice" role="status">
          {current.status === 'stale'
            ? 'The last monitor report is out of date. Previous results are hidden until a fresh report arrives.'
            : data.mode === 'live'
              ? 'No valid monitor report yet. Check the server monitor and its read-only status folder.'
              : 'Server backup and disk checks are available on monitored live installations.'}
        </p>
      )}
      <div className="health-grid">
        <Group title="Application and server" readings={services} />
        <Group title="Backup and storage" readings={recovery} />
        <Group
          title={'Connections · ' + business}
          readings={[
            ['Email collection', ...channelLabels[data.email]],
            ['WhatsApp', ...channelLabels[data.whatsapp]],
          ]}
        />
      </div>
      <p className="health-note">
        Server checks cover this installation. Connections reflect the selected business. Refresh
        reads the latest results without sending a test message or running a backup.
      </p>
    </>
  )
}

export default function SystemHealth({
  business,
  updates,
}: {
  business: string
  updates: ReturnType<typeof useUpdates>
}) {
  const query = useQuery({
    queryKey: ['desk', 'health', activeBusiness],
    queryFn: async ({ signal }) => {
      const controller = new AbortController()
      const cancel = () => controller.abort()
      signal.addEventListener('abort', cancel, { once: true })
      const timer = setTimeout(cancel, 10000)
      try {
        const result = await businessFetch('/v1/agent/health', {
          cache: 'no-store',
          signal: controller.signal,
        })
        if (!result.ok) throw Error('Health check unavailable')
        return healthResponse.parse(await result.json())
      } finally {
        clearTimeout(timer)
        signal.removeEventListener('abort', cancel)
      }
    },
    refetchInterval: 60000,
    retry: false,
    gcTime: 0,
  })
  return (
    <section className="health-page" aria-label="System Health">
      <div className="health-bar">
        <h2>
          <Activity aria-hidden /> {query.isError ? 'Check unavailable' : query.data ?
            query.data.mode === 'trial' ? 'Trial workspace' :
            query.data.mode === 'preparation' ? 'Preparation mode' :
            'Service overview' : 'Connecting…'}
        </h2>
        <button
          className="ag-link"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCw size={16} aria-hidden /> {query.isFetching ? 'Checking…' : 'Refresh'}
        </button>
      </div>
      {query.isError ? (
        <p role="alert" className="health-notice">
          Could not check Desk. Check your connection and refresh, or sign in again.
        </p>
      ) : query.data ? (
        <Snapshot data={query.data} business={business} />
      ) : (
        <p role="status">Checking Desk…</p>
      )}
      <UpdateSettings updates={updates} />
    </section>
  )
}
