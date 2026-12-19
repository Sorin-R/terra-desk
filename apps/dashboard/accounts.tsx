import { connectionsPaused, preparing, trial } from './business.ts'
import { activeBusiness as org, switchBusiness as choose, primaryBusiness } from './business.ts'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Building2, Plus, Pause, Play, KeyRound, ArrowUpRight } from 'lucide-react'
import { api } from './agent.tsx'
import {
  providers,
  mailProviders,
  primary,
  type Directory,
  type Credentials,
} from '../../packages/contracts/accounts.ts'
import { money } from '../../packages/contracts/sales.ts'
import { ChannelIcon } from './inbox-metrics.tsx'
import type { MessageChannel } from '../../packages/contracts/shadow.ts'
import './accounts.css'

export function useDirectory() {
  return useQuery({
    queryKey: ['desk', 'agent', 'accounts'],
    queryFn: () => api<Directory>('accounts'),
    staleTime: 15000,
    refetchInterval: 60000,
    retry: false,
  })
}
type SelectProps = { value: string; change: (id: string) => void }
export function AccountFilter({ value, change }: SelectProps) {
  const { data } = useDirectory()
  if (!data?.businesses?.length) return null
  return (
    <div className="account-filter ag">
      <Building2 size={17} />
      <select
        aria-label="Business or account"
        value={value}
        onChange={(e) => change(e.target.value)}
      >
        <option value="all">
          All accounts · {data.businesses.find((b) => b.id === org)?.name}
        </option>
        {data.accounts.map((a) => (
          <option key={a.id} value={a.id}>
            {a.label}
            {!a.active ? ' · Paused' : ''}
          </option>
        ))}
      </select>
      {data.businesses.length === 1 && (
        <a href="#settings">
          Manage accounts <ArrowUpRight size={14} />
        </a>
      )}
    </div>
  )
}
export function Accounts({ report = false }: { report?: boolean }) {
  const { data, error } = useDirectory()

  const [edit, form] = useState('')
  const [kind, provider] = useState<Credentials['provider']>('hostinger')
  const [notice, tell] = useState('')
  const client = useQueryClient()
  const save = useMutation({
    mutationFn: ({ suffix, body }: { suffix: string; body: object }) =>
      api<{ id?: string }>('accounts' + suffix, body),
    onSuccess: async (result, { suffix }) => {
      await client.invalidateQueries({ queryKey: ['desk'] })
      if (suffix === '/business' && result.id) choose(result.id)
      document.querySelector('.accounts')?.scrollIntoView({ block: 'nearest' })
      tell(
        suffix === '/business'
          ? 'Business added. Set up its catalogue and permissions in Skills.'
          : suffix === '/state'
            ? 'Account updated.'
            : mail
              ? 'Mailbox verified. The reader checks for new messages.'
              : 'Account verified. Check the messages subscription in Meta and send a test message.',
      )
      form('')
    },
  })
  const mail = mailProviders.some((p) => p === kind)
  const existing = data?.accounts?.find((a) => a.id === edit)
  function start(action: string) {
    save.reset()
    form(action)
    tell('')
    provider(data?.accounts.find((a) => a.id === action)?.provider ?? 'hostinger')
  }
  if (!data?.businesses?.length)
    return error ? <p role="alert">Account list unavailable. Refresh to try again.</p> : null
  const b = data.businesses.find((b) => b.id === org)
  return (
    <section
      className={'ag accounts' + (report ? ' card' : '')}
      aria-label={report ? 'Performance by account' : 'Business accounts'}
    >
      <div className="ag-line">
        <Building2 />
        <h2>{report ? 'Performance by account' : 'Business accounts'}</h2>
        {!report && !edit && !preparing && (
          <>
            <button onClick={() => start('business')}>
              <Plus />
              Add business
            </button>
            {!trial && (
              <button className="ag-main" onClick={() => start('account')}>
                <Plus />
                Add account
              </button>
            )}
          </>
        )}
      </div>
      <p>
        {report
          ? 'Retained messages, admitted sales enquiries and won deal values.'
          : preparing
            ? 'Account changes are paused during VPS preparation.'
            : trial
              ? 'Account connections are off during this trial.'
              : primaryBusiness
                ? 'Switching businesses changes your entire dashboard. Manage primary connections below.'
                : `Use Add account to connect an inbox to ${b?.name}. Tools and credentials below belong only to this business.`}
      </p>
      {!edit && (
        <div className="ag-tags org-tabs">
          {data.businesses.map((b) => (
            <button
              key={b.id}
              onClick={() => {
                choose(b.id)
                tell('')
              }}
              aria-pressed={b.id === org}
            >
              {b.name}
            </button>
          ))}
        </div>
      )}
      {edit ? (
        <form
          key={edit}
          onSubmit={(e) => {
            e.preventDefault()
            const fields = Object.fromEntries(new FormData(e.currentTarget))
            if (edit === 'business')
              save.mutate({ suffix: '/business', body: { name: fields.name } })
            else
              save.mutate({
                suffix: '',
                body: {
                  ...fields,
                  ...(existing ? { id: existing.id } : {}),
                  provider: kind,
                  business: org,
                  ...(fields.unified ? { unified: true } : {}),
                },
              })
          }}
        >
          <fieldset className="ag-plain" disabled={save.isPending}>
            {edit === 'business' ? (
              <label>
                Business name
                <input name="name" required maxLength={72} placeholder="Your business or brand" />
              </label>
            ) : (
              <>
                <h3>
                  {existing ? 'Update access' : 'Add account'} · {b?.name}
                </h3>
                <div className="acct-fields">
                  <label>
                    Provider
                    <select
                      disabled={!!existing}
                      value={kind}
                      onChange={(e) => provider(e.target.value as typeof kind)}
                    >
                      {Object.entries(providers).map(([id, label]) => (
                        <option key={id} value={id}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Account label
                    <input
                      required
                      name="label"
                      maxLength={72}
                      defaultValue={existing?.label}
                      placeholder="Sales team"
                    />
                  </label>
                  <label>
                    {mail
                      ? 'Mailbox address'
                      : kind === 'whatsapp'
                        ? 'Phone number ID'
                        : kind === 'instagram'
                          ? 'Professional account ID'
                          : 'Facebook Page ID'}
                    <input
                      type={mail ? 'email' : 'text'}
                      required
                      readOnly={!!existing}
                      name="address"
                      defaultValue={existing?.address}
                      key={kind}
                      autoComplete="off"
                    />
                  </label>
                  {kind === 'whatsapp' && (
                    <label>
                      WhatsApp Business Account ID
                      <input required name="waba" />
                    </label>
                  )}
                  {kind === 'outlook' && (
                    <>
                      <label>
                        Microsoft application ID
                        <input name="client" required />
                      </label>
                      <label>
                        Client secret if required
                        <input type="password" name="clientSecret" autoComplete="new-password" />
                      </label>
                    </>
                  )}
                  <label>
                    {
                      {
                        hostinger: 'Mailbox password',
                        gmail: 'Google app password',
                        outlook: 'OAuth refresh token',
                        messenger: 'Page access token',
                        instagram: 'Instagram access token',
                        whatsapp: 'Cloud API access token',
                      }[kind]
                    }
                    <input
                      key={kind}
                      name="token"
                      type="password"
                      required
                      autoComplete="new-password"
                    />
                  </label>
                </div>
                {kind === 'instagram' && (
                  <label className="ag-check">
                    <input type="checkbox" name="unified" />
                    Use Unified Login instead of Instagram Login
                  </label>
                )}
                <p>
                  {mail
                    ? 'Checks IMAP and SMTP without sending. Reads new mail only. Reconnecting resumes the saved position.'
                    : 'Use the installation’s Meta developer app with a separate account ID and token. Subscribe this account to messages in Meta. No subscriptions are changed here.'}
                </p>
                {kind === 'outlook' && (
                  <small>
                    Requires an authorised application with IMAP, SMTP and offline access.
                  </small>
                )}
                {kind === 'whatsapp' && (
                  <small>
                    Only add a number already on the Cloud API. This does not register or migrate a
                    phone.
                  </small>
                )}
                <p>
                  {b?.consent
                    ? 'OpenAI processing follows this business’s enabled channels. Masked messages can incur charges.'
                    : 'AI processing is off for this business.'}
                </p>
              </>
            )}
            <div className="ag-tags">
              <button className="ag-main" type="submit">
                {save.isPending
                  ? 'Checking…'
                  : edit === 'business'
                    ? 'Create business'
                    : 'Verify and save'}
              </button>
              <button type="button" onClick={() => start('')}>
                Cancel
              </button>
            </div>
          </fieldset>
        </form>
      ) : (
        <div className="account-list">
          {!connectionsPaused &&
            data.accounts
              .filter((a) => a.business === org)
              .map((a) => (
                <div className="acct-row" data-source={a.channel} key={a.id}>
                  <span className="acct-icon">
                    <ChannelIcon channel={a.channel as MessageChannel} />
                  </span>
                  <div>
                    <strong>{a.label}</strong>
                    <small>
                      {providers[a.provider]}
                      {a.label !== a.address && a.address ? ' · ' + a.address : ''}
                    </small>
                  </div>
                  {report ? (
                    <>
                      <span>{a.received} received</span>
                      <span>{a.qualified} opportunities</span>
                      <span>{a.won} won</span>
                      <strong>{money(a.revenue)}</strong>
                    </>
                  ) : (
                    <>
                      <small>
                        {primary.includes(a.id)
                          ? a.address
                            ? 'Primary'
                            : 'Primary setup below'
                          : !a.active
                            ? 'Paused'
                            : a.status === 'received'
                              ? 'Message received'
                              : a.status === 'online'
                                ? 'Online'
                                : (a.status?.replaceAll('_', ' ') ??
                                  (a.channel === 'email'
                                    ? 'Waiting for reader'
                                    : 'Awaiting message'))}
                      </small>
                      {!primary.includes(a.id) && (
                        <div className="ag-tags">
                          <button disabled={save.isPending} onClick={() => start(a.id)}>
                            <KeyRound />
                            Update
                          </button>
                          <button
                            disabled={save.isPending}
                            onClick={() =>
                              save.mutate({
                                suffix: '/state',
                                body: { id: a.id, active: !a.active },
                              })
                            }
                          >
                            {a.active ? <Pause /> : <Play />}
                            {a.active ? 'Pause' : 'Resume'}
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              ))}
          {!connectionsPaused && !data.accounts.some((a) => a.business === org) && (
            <p>
              No accounts yet for <strong>{b?.name}</strong>. Connect a mailbox or social account to
              start receiving messages.
            </p>
          )}
        </div>
      )}
      {save.error && <p role="alert">{save.error.message}</p>}
      {notice && <p role="status">{notice}</p>}
    </section>
  )
}
