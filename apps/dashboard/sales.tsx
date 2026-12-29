import { activeBusiness as business } from './business.ts'
import { AccountFilter } from './accounts.tsx'
import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  ArrowUpRight,
  BellRing,
  ChartNoAxesColumn,
  Check,
  Clock3,
  Columns3,
  GripVertical,
  Search,
  SlidersHorizontal,
  Sparkles,
  UsersRound,
  Inbox,
} from 'lucide-react'
import { StageChoice, useSaveDeal } from './sales-editor.tsx'
import { api, useSettings, settingsPath } from './agent.tsx'
import { ChannelIcon, channelLabels, sources } from './inbox-metrics.tsx'
import { ShadowCase } from './shadow.tsx'
import { type AgentSettings } from '../../packages/contracts/agent.ts'
import {
  closed,
  money,
  reminderDate,
  stages,
  stageNames,
  type Options,
  type SalesData,
  type Opportunity,
  type Stage,
} from '../../packages/contracts/sales.ts'
import './sales.css'

function useSales() {
  return useQuery({
    queryKey: ['desk', 'agent', 'sales', 'board'],
    queryFn: () => api<SalesData>('sales'),
    refetchInterval: 60000,
    gcTime: 0,
  })
}
const sum = (items: Opportunity[]) =>
  items.reduce((a, v) => a + Math.round((v.deal.value ?? 0) * 100), 0) / 100
const due = (d: Opportunity, today: string) =>
  !closed(d.deal.stage) && !!d.deal.remind && d.deal.remind <= today
const day = (date: string) =>
  new Date(date).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Europe/London',
  })
const percent = (won: number, n: number) => (n ? Math.round((won / n) * 100) + '%' : '—')
const sortDue = (a: Opportunity, b: Opportunity) =>
  (a.deal.remind ?? '').localeCompare(b.deal.remind ?? '')
const tabs = [
  ['Pipeline', Columns3],
  ['Customers', UsersRound],
  ['Follow-ups', BellRing],
  ['Performance', ChartNoAxesColumn],
  ['Preferences', SlidersHorizontal],
] as const

function Insights({ data, full = false }: { data: SalesData; full?: boolean }) {
  const { deals } = data
  const open = deals.filter((d) => !closed(d.deal.stage)),
    won = deals.filter((d) => d.deal.stage === 'won')
  return (
    <>
      <div className="sales-metrics">
        {[
          [
            'Open pipeline',
            money(sum(open)),
            open.length + (open.length === 1 ? ' opportunity' : ' opportunities'),
          ],
          ['Won revenue', money(sum(won)), won.length + ' won'],
          [
            'Win rate',
            percent(won.length, deals.length - open.length),
            deals.length - open.length + ' closed',
          ],
          ['Due now', deals.filter((d) => due(d, data.today)).length, 'Follow-ups'],
        ].map(([name, value, label]) => (
          <div key={name}>
            <small>{name}</small>
            <strong>{value}</strong>
            <small>{label}</small>
          </div>
        ))}
      </div>
      {full && (
        <section className="card sales-panel">
          <h2>Revenue by channel</h2>
          {sources.map((channel) => {
            const list = deals.filter((d) => (d.source ?? d.channel) === channel),
              victories = list.filter((d) => d.deal.stage === 'won')
            return (
              <div key={channel} className="sales-row" data-source={channel}>
                <span className="sales-source">
                  <ChannelIcon channel={channel} />
                  {channelLabels[channel]}
                </span>
                <span>{list.length} opportunities</span>
                <span>{victories.length} won</span>
                <strong>{money(sum(victories))}</strong>
              </div>
            )
          })}
          <p>
            All retained sales enquiries · Includes archived deals. Win rate uses closed
            opportunities. Values come from your records. Estimates stay separate until you set them
            as deal values.
          </p>
          <p>
            {data.requests} generated drafts across all accounts · {data.tokens.toLocaleString()}{' '}
            tokens · {data.cost.toFixed(4)} USD estimated drafting cost
          </p>
        </section>
      )}
    </>
  )
}
export function SalesReport() {
  const sales = useSales()
  return sales.data ? (
    <section className="ag sales sales-report">
      <div className="ag-line">
        <h2>Sales performance</h2>
        <a href="#sales">
          Open sales <ArrowUpRight size={16} />
        </a>
      </div>
      <Insights data={sales.data} full />
    </section>
  ) : null
}
export function SalesNotice() {
  const { data } = useSales()
  const n = data?.deals.filter((d) => due(d, data.today)).length
  return n ? (
    <a className="sales-notice" href="#sales">
      <BellRing size={16} />
      {n} sales follow-up{n === 1 ? '' : 's'} due <ArrowUpRight size={14} />
    </a>
  ) : null
}
export function SalesPage({onInvoice}:{onInvoice:(id:string)=>void}) {
  const sales = useSales()
  const [scope, filter] = useState('all')

  const settings = useSettings(business)
  const [tab, select] = useState<string>('Pipeline')
  const [search, type] = useState('')
  const [selected, open] = useState<{
    entry: Opportunity
    sales: 'assistant' | 'enquiry'
  } | null>(null)
  const [drag, move] = useState('')
  const save = useSaveDeal()
  if (sales.error) return <p role="alert">{sales.error.message}</p>
  if (!sales.data) return <p>Opening sales…</p>
  const data = {
    ...sales.data,
    deals: sales.data.deals.filter(
      (d) => scope === 'all' || scope === d.account || scope === d.business,
    ),
  }
  const items = data.deals.filter((d) =>
    [d.name, d.company, d.product, d.address, d.subject, channelLabels[d.source ?? d.channel]]
      .join(' ')
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  )
  const upcoming = items.filter((d) => d.deal.remind && !closed(d.deal.stage)).sort(sortDue)
  const groups = new Map<string, Opportunity[]>()
  for (const d of items) {
    const group = groups.get(d.customer) ?? []
    group.push(d)
    groups.set(d.customer, group)
  }
  const n = data.deals.filter((d) => due(d, data.today)).length
  function view(d: Opportunity, sales: 'assistant' | 'enquiry' = 'enquiry') {
    window.scrollTo(0, 0)
    open({ entry: d, sales })
  }
  if (selected)
    return (
      <ShadowCase
        {...selected}
        back={() => {
          open(null)
          window.scrollTo(0, 0)
        }}
        backLabel="Back to Sales"
      />
    )
  function stage(item: Opportunity, stage: Stage) {
    if (item.deal.stage === stage || save.isPending) return
    const remind = closed(stage)
      ? null
      : (item.deal.remind ?? (item.days ? reminderDate(data.today, item.days) : null))
    save.mutate({ item, deal: { ...item.deal, stage, remind } })
  }
  return (
    <div className="ag sales">
      {tab !== 'Preferences' && <AccountFilter value={scope} change={filter} />}
      <Insights data={data} full={tab === 'Performance'} />
      <div className="ag-nav">
        {tabs.map(([name, Icon]) => (
          <button
            key={name}
            aria-pressed={tab === name}
            onClick={() => {
              select(name)
              type('')
            }}
          >
            <Icon />
            {name}
            {name === 'Follow-ups' && n > 0 && <em>{n}</em>}
          </button>
        ))}
      </div>
      {save.error && <p role="alert">{save.error.message}</p>}
      {tab === 'Preferences' ? (
        settings.data ? (
          <Preferences
            business={business}
            key={business + settings.data.revision}
            source={settings.data}
          />
        ) : (
          <p>{settings.error?.message || 'Opening preferences…'}</p>
        )
      ) : tab === 'Performance' ? null : (
        <>
          <div className="sales-toolbar">
            <div>
              <h2>{tab === 'Pipeline' ? 'Sales pipeline' : tab}</h2>
              <p>
                {tab === 'Pipeline'
                  ? 'Select a customer to read the enquiry or open Sales assistant to draft a reply.'
                  : tab === 'Customers'
                    ? 'Profiles use customer email or the sender on a connected account.'
                    : 'Reminders use UK dates. No messages are sent automatically.'}
              </p>
            </div>
            <label>
              <Search />
              <input
                type="search"
                aria-label="Search opportunities"
                value={search}
                onChange={(e) => type(e.target.value)}
                placeholder="Search opportunities"
              />
            </label>
          </div>
          {tab === 'Pipeline' && (
            <div className="sales-board">
              {stages.map((s) => {
                const list = items.filter((d) => d.deal.stage === s)
                return (
                  <section
                    className="sales-column"
                    key={s}
                    data-stage={s}
                    aria-label={stageNames[s]}
                    onDragOver={(e) => {
                      if (drag) e.preventDefault()
                    }}
                    onDrop={(e) => {
                      e.preventDefault()
                      const item = items.find((d) => d.id === drag)
                      if (item) stage(item, s)
                      move('')
                    }}
                  >
                    <div className="ag-line">
                      <b>{stageNames[s]}</b>
                      <small>{list.length}</small>
                    </div>
                    <strong>{money(sum(list))}</strong>
                    {!list.length && (
                      <p className="sales-drop">{drag ? 'Drop here' : 'No deals'}</p>
                    )}
                    {list.map((d) => (
                      <article
                        key={d.id}
                        data-source={d.source ?? d.channel}
                        draggable={!save.isPending}
                        onDragStart={(e) => {
                          move(d.id)
                          e.dataTransfer.setData('text/plain', d.id)
                          e.dataTransfer.effectAllowed = 'move'
                        }}
                        onDragEnd={() => move('')}
                      >
                        <button className="deal-card" onClick={() => view(d)}>
                          <span className="sales-source">
                            <ChannelIcon channel={d.source ?? d.channel} />
                            {channelLabels[d.source ?? d.channel]}
                            <GripVertical />
                          </span>
                          <strong>{d.name}</strong>
                          <small>{d.accountLabel}</small>
                          <span>{d.product || d.subject}</span>
                          <b>{d.deal.value === null ? 'Unpriced' : money(d.deal.value)}</b>
                          {d.archived && <small>Archived message</small>}
                          {d.deal.remind && (
                            <small data-due={due(d, data.today)}>
                              <Clock3 size={12} /> {day(d.deal.remind)}
                            </small>
                          )}
                        </button>
                        <button className="ag-link bill-deal" onClick={()=>onInvoice(d.id)}>Create invoice <ArrowUpRight size={14}/></button>
                        <StageChoice
                          stage={s}
                          label={'Stage for ' + d.name + ' ' + d.id.slice(-5)}
                          set={(v) => stage(d, v)}
                          disabled={save.isPending}
                        />
                        <button
                          type="button"
                          className="sales-launch"
                          onClick={() => view(d, 'assistant')}
                        >
                          <Sparkles aria-hidden="true" /> Sales assistant
                        </button>
                      </article>
                    ))}
                  </section>
                )
              })}
            </div>
          )}
          {tab === 'Customers' && (
            <div className="sales-customers">
              {Array.from(groups, ([id, group]) => {
                const d = group[0]!
                return (
                  <section key={id} className="card sales-panel">
                    <small>
                      {group.length} {group.length === 1 ? 'opportunity' : 'opportunities'} ·{' '}
                      {money(sum(group.filter((i) => i.deal.stage === 'won')))} won
                    </small>
                    <h3>{d.name}</h3>
                    <p>{d.company}</p>
                    <p>{d.address}</p>
                    {group.map((v) => (
                      <button
                        key={v.id}
                        className="sales-customer"
                        data-source={v.source ?? v.channel}
                        onClick={() => view(v)}
                      >
                        <ChannelIcon channel={v.source ?? v.channel} />
                        <span>
                          {v.product || v.subject}
                          <small>
                            {day(v.received)} · {stageNames[v.deal.stage]}
                          </small>
                        </span>
                        <ArrowUpRight />
                      </button>
                    ))}
                  </section>
                )
              })}
            </div>
          )}
          {tab === 'Follow-ups' && (
            <section className="card sales-panel">
              {!upcoming.length && <p>No follow-ups scheduled.</p>}
              {upcoming.map((d) => (
                <div key={d.id} className="sales-row" data-source={d.source ?? d.channel}>
                  <button className="sales-source" onClick={() => view(d)}>
                    <ChannelIcon channel={d.source ?? d.channel} />
                    {d.name}
                  </button>
                  <span>{d.product || d.subject}</span>
                  <b data-due={due(d, data.today)}>{day(d.deal.remind!)}</b>
                  <div className="ag-tags">
                    <button
                      disabled={save.isPending}
                      onClick={() =>
                        save.mutate({
                          item: d,
                          deal: {
                            ...d.deal,
                            remind: reminderDate(
                              d.deal.remind! > data.today ? d.deal.remind! : data.today,
                              1,
                            ),
                          },
                        })
                      }
                    >
                      +1 day
                    </button>
                    <button
                      disabled={save.isPending}
                      onClick={() =>
                        save.mutate({
                          item: d,
                          deal: { ...d.deal, remind: null },
                        })
                      }
                    >
                      <Check />
                      Done
                    </button>
                  </div>
                </div>
              ))}
            </section>
          )}
          {!items.length && tab !== 'Follow-ups' && (
            <div className="sales-empty">
              <Inbox />
              <b>{search ? 'No matching sales' : 'Waiting for your first opportunity'}</b>
              <p>
                Qualified leads and product enquiries appear automatically after analysis or review.
              </p>
              <a href="#hostinger">Open inbox ↗</a>
            </div>
          )}
        </>
      )}
    </div>
  )
}
function Preferences({ source, business }: { source: AgentSettings; business: string }) {
  const [draft, set] = useState<Options>(source.config.sales)
  const client = useQueryClient()
  const save = useMutation({
    mutationFn: () =>
      api(settingsPath(business), {
        revision: source.revision,
        config: { ...source.config, sales: draft },
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['desk', 'agent'] }),
  })
  return (
    <section className="card sales-panel">
      <h2>Sales preferences</h2>
      <p>
        {source.config.business} · These settings apply only to this business. Preview and manual
        Send are always required.
      </p>
      <label className="ag-check">
        <input
          type="checkbox"
          checked={draft.drafting}
          onChange={(e) => set({ ...draft, drafting: e.target.checked })}
        />
        Allow on-demand OpenAI drafts
      </label>
      <label className="ag-check">
        <input
          type="checkbox"
          checked={draft.memory}
          onChange={(e) => set({ ...draft, memory: e.target.checked })}
        />
        Use masked conversation history for this customer
      </label>
      <p>
        Up to four previous exchanges may be shared with OpenAI. Switch this off for shared customer
        inboxes. API charges apply.
      </p>
      <div className="sales-fields">
        <label>
          Reply tone
          <select
            value={draft.tone}
            onChange={(e) => set({ ...draft, tone: e.target.value as Options['tone'] })}
          >
            {['Warm', 'Formal', 'Concise'].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          Estimate approval
          <select
            value={draft.pricing}
            onChange={(e) => set({ ...draft, pricing: e.target.value as Options['pricing'] })}
          >
            <option value="confirm">Owner confirms price</option>
            <option value="catalogue">Fixed catalogue prices only</option>
            <option value="disabled">Disable estimates</option>
          </select>
        </label>
        <label>
          Default reminder (days)
          <input
            type="number"
            min={0}
            max={90}
            value={draft.days}
            onChange={(e) => set({ ...draft, days: Number(e.target.value) })}
          />
        </label>
      </div>
      <p>
        Use 0 to turn off automatic reminder dates. Individual saved dates stay in place. Configure
        channel permissions and prices in <a href="#skills">Skills ↗</a>.
      </p>
      <button
        className="ag-main"
        disabled={save.isPending || JSON.stringify(draft) === JSON.stringify(source.config.sales)}
        onClick={() => save.mutate()}
      >
        Save preferences
      </button>
      {save.error && <p role="alert">{save.error.message}</p>}
    </section>
  )
}
