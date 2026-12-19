import { businessFetch, activeBusiness } from './business.ts'

import { useState, useRef, useEffect } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Sparkles,
  Layers3,
  BookOpen,
  SquarePen,
  Plus,
  SlidersHorizontal,
  FlaskConical,
  ArrowUpRight,
  Check,
  Upload,
  X,
  Copy,
  Trash2,
  ChevronDown,
  ShieldCheck,
  PackageOpen,
} from 'lucide-react'
import {
  categories,
  categoryKeys,
  channels,
  config,
  isSale,
  skill,
  product,
  type Skill,
  type Product,
  type AgentSettings,
  type AgentConfig,
  type Feedback,
  type AgentStats,
  type Assessment,
  type Result,
  type Category,
  type Mode,
} from '../../packages/contracts/agent.ts'
import { library, importSkill } from '../../packages/contracts/library.ts'
import { socialNames, type MessageChannel } from '../../packages/contracts/shadow.ts'
import './agent.css'

const names = { email: 'Email', quote: 'Quote Forms', ...socialNames }
export async function api<T>(path: string, data?: unknown): Promise<T> {
  const res = await businessFetch(
    '/v1/agent/' + path,
    data === undefined
      ? { cache: 'no-store' }
      : {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-desk': '1' },
          body: JSON.stringify(data),
        },
  )
  const body = await res.json()
  if (!res.ok) throw Error(body?.error || 'Request failed. Refresh the page.')
  return body
}
export function settingsPath(business = activeBusiness) {
  return business === 'main' ? 'settings' : 'settings?business=' + encodeURIComponent(business)
}
export function useSettings(business = activeBusiness) {
  return useQuery({
    queryKey: ['desk', 'agent', 'settings', business],
    queryFn: () => api<AgentSettings>(settingsPath(business)),
    gcTime: 0,
    staleTime: 15000,
  })
}
export function Badge({ value, sorted = false }: { value: Category; sorted?: boolean }) {
  return (
    <span className="ag-badge" data-kind={value}>
      {sorted ? 'Filed · ' : ''}
      {categories[value]}
    </span>
  )
}
function options() {
  return categoryKeys.map((c) => (
    <option key={c} value={c}>
      {categories[c]}
    </option>
  ))
}
export function AgentFilter({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="ag-filter">
      <label>
        <Sparkles size={15} />
        AI category
        <select value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="all">All categories</option>
          <option value="sorted">Auto-filed</option>
          {options()}
        </select>
      </label>
      <a href="#skills">
        Agent skills <ArrowUpRight size={15} />
      </a>
    </div>
  )
}
export function SkillsPage() {
  const business = activeBusiness
  const data = useSettings(business)
  if (!data.data) return <p role="status">{data.error?.message || 'Loading your skills…'}</p>
  return (
    <>
      <Workspace key={business} business={business} initial={data.data} />
    </>
  )
}
const sections = [
  ['My skills', Layers3],
  ['Catalogue', BookOpen],
  ['Channels', SlidersHorizontal],
  ['Test lab', FlaskConical],
] as const
function blank(isSkill: boolean): Skill | Product {
  const common = { name: '', id: crypto.randomUUID(), description: '', enabled: true }
  return isSkill
    ? { ...common, instructions: '', channels: [...channels] }
    : { ...common, terms: '', price: '' }
}
function Workspace({ initial, business }: { initial: AgentSettings; business: string }) {
  const [base, setBase] = useState(initial)
  const [draft, set] = useState(base.config)
  const [section, select] = useState<string>('My skills')
  const [edit, open] = useState<Skill | Product | null>(null)
  const [browse, show] = useState(false)
  const [notice, tell] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const client = useQueryClient()
  const dirty = JSON.stringify(base.config) !== JSON.stringify(draft)
  const parsed = config.safeParse(draft)
  const save = useMutation({
    mutationFn: () =>
      api<{ revision: number }>(settingsPath(business), { revision: base.revision, config: draft }),
    onSuccess: ({ revision }) => {
      setBase({ ...initial, config: draft, revision })
      tell('Saved · Changes apply to new messages.')
      void client.invalidateQueries({ queryKey: ['desk', 'agent'] })
    },
  })
  const skills = section === 'My skills'
  const active = channels.filter((c) => draft.modes[c] !== 'off')
  function apply(item: Skill | Product) {
    function put<T extends Skill | Product>(list: T[], v: T) {
      return list.some((i) => i.id === v.id)
        ? list.map((i) => (i.id === v.id ? v : i))
        : [...list, v]
    }
    set(
      'instructions' in item
        ? { ...draft, skills: put(draft.skills, item) }
        : { ...draft, products: put(draft.products, item) },
    )
    open(null)
    show(false)
    tell('')
  }
  function remove(item: Skill | Product) {
    if (
      !confirm(
        'Remove ' +
          item.name +
          ' from this workspace? You can still discard the changes before saving.',
      )
    )
      return
    set(
      'instructions' in item
        ? { ...draft, skills: draft.skills.filter((i) => i.id !== item.id) }
        : { ...draft, products: draft.products.filter((i) => i.id !== item.id) },
    )
    open(null)
  }
  function commit() {
    if (
      channels.some(
        (c) => draft.modes[c] === 'automatic' && base.config.modes[c] !== 'automatic',
      ) &&
      !confirm(
        'Automatically file high-confidence assessments in dashboard categories? This never sends or deletes a message.',
      )
    )
      return
    if (
      ((base.config.consent && !draft.consent) ||
        channels.some((c) => base.config.modes[c] !== 'off' && draft.modes[c] === 'off')) &&
      !confirm(
        'Cancel pending analysis on disabled channels? Messages and completed results stay in place.',
      )
    )
      return
    tell('')
    save.mutate()
  }
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  return (
    <div className="ag">
      <div className="ag-hero card">
        <div className="ag-icon">
          <Sparkles />
        </div>
        <div>
          <small>{draft.business} / INBOX AGENT</small>
          <h2>Message analysis</h2>
          <p>
            {!draft.consent
              ? 'Enable OpenAI processing in Channels to start analysis.'
              : !active.length
                ? 'All channels are off.'
                : active.every((c) => draft.modes[c] === 'shadow')
                  ? 'Shadow mode · Suggestions only on ' + active.length + ' channels.'
                  : 'Custom channel modes · Review filing rules in Channels.'}{' '}
            Replies always require approval.
          </p>
        </div>
        <a className="ag-provider" href="#settings">
          <i data-ready={initial.ready} />
          {initial.ready ? 'OpenAI key saved' : 'Add OpenAI key'} <ArrowUpRight size={15} />
        </a>
      </div>
      <div className="ag-nav">
        {sections.map(([name, Icon]) => (
          <button
            key={name}
            aria-pressed={section === name}
            onClick={() => {
              select(name)
              show(false)
            }}
          >
            <Icon />
            {name}
          </button>
        ))}
      </div>
      <div className="ag-save" role="status">
        <span>
          {save.error?.message ||
            (!parsed.success
              ? parsed.error.issues[0]?.message
              : dirty
                ? 'Unsaved changes · Save before leaving this page.'
                : notice || 'Revision ' + base.revision + ' · Private to this installation')}
        </span>
        {dirty && (
          <button
            disabled={save.isPending}
            onClick={() => {
              set(base.config)
              save.reset()
              tell('')
            }}
          >
            Discard edits
          </button>
        )}
        <button
          className="ag-main"
          onClick={commit}
          disabled={!dirty || save.isPending || !parsed.success}
        >
          <Check /> {save.isPending ? 'Saving…' : 'Save changes'}
        </button>
      </div>
      <fieldset className="ag-plain" disabled={save.isPending}>
        {(skills || section === 'Catalogue') && (
          <>
            <div className="ag-title">
              <div>
                <h2>{skills ? 'Agent skills' : 'Products & services'}</h2>
                <p>
                  {skills
                    ? 'Choose how your agent interprets a message.'
                    : 'Define what you sell. Only enabled offerings can match a buyer.'}
                </p>
              </div>
              {skills && (
                <>
                  <input
                    type="file"
                    hidden
                    ref={file}
                    accept=".md,.txt"
                    onChange={async (e) => {
                      const f = e.target.files?.[0]
                      e.target.value = ''
                      if (!f) return
                      try {
                        if (f.size > 20000) throw Error('Choose a text file under 20 KB.')
                        open(importSkill(await f.text(), f.name))
                      } catch (err) {
                        tell((err as Error).message)
                      }
                    }}
                  />
                  <button onClick={() => file.current?.click()}>
                    <Upload /> Import file
                  </button>
                  <button aria-expanded={browse} onClick={() => show(!browse)}>
                    <BookOpen /> Library <ChevronDown />
                  </button>
                </>
              )}
              <button className="ag-main" onClick={() => open(blank(skills))}>
                <Plus />
                {skills ? 'New skill' : 'New product'}
              </button>
            </div>
            {skills && activeBusiness === 'main' && (
              <div className="card ag-line">
                <ShieldCheck />
                <strong>Website Chat · Built-in rule</strong>
                <span>
                  Emails to hello@studio.test with subjects starting with <b>[Chat]</b> go to
                  Website Chat and Qualified. Replies still require a checked address and your
                  approval.
                </span>
              </div>
            )}
            {skills && browse && (
              <div className="ag-library card">
                <h3>Skill library</h3>
                {library.map((k) => {
                  const added = draft.skills.some((i) => i.id === k.id)
                  return (
                    <div key={k.id}>
                      <div>
                        <b>{k.name}</b>
                        <p>{k.description}</p>
                      </div>
                      <button
                        aria-label={'Add ' + k.name}
                        disabled={added}
                        onClick={() => apply(k)}
                      >
                        {added ? 'Added' : 'Add'}
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
            {!skills && (
              <label className="ag-business">
                Business name
                <input
                  maxLength={100}
                  value={draft.business}
                  onChange={(e) => set({ ...draft, business: e.target.value })}
                />
              </label>
            )}
            <div className="ag-grid">
              {(skills ? draft.skills : draft.products).map((item, i) => (
                <section key={item.id} className="ag-item card" data-disabled={!item.enabled}>
                  <div className="ag-line">
                    <span className="ag-glyph" data-tone={i % 4}>
                      {'instructions' in item ? <Layers3 /> : <PackageOpen />}
                    </span>
                    <button
                      role="switch"
                      aria-label={'Enable ' + item.name}
                      aria-checked={item.enabled}
                      onClick={() => apply({ ...item, enabled: !item.enabled })}
                    >
                      <i />
                    </button>
                  </div>
                  <h3>{item.name}</h3>
                  <p>{item.description}</p>
                  <div className="ag-foot">
                    <small>
                      {'instructions' in item
                        ? item.channels.length === 5
                          ? 'All channels'
                          : item.channels.map((c) => names[c]).join(' · ')
                        : item.price || 'On request'}
                    </small>
                    <button
                      aria-label={'Duplicate ' + item.name}
                      onClick={() =>
                        open({
                          ...item,
                          id: crypto.randomUUID(),
                          name: item.name + ' copy',
                          enabled: false,
                        })
                      }
                    >
                      <Copy />
                    </button>
                    <button aria-label={'Edit ' + item.name} onClick={() => open(item)}>
                      <SquarePen /> Edit
                    </button>
                  </div>
                </section>
              ))}
              <button className="ag-empty" onClick={() => open(blank(skills))}>
                <Plus /> {skills ? 'Create a skill' : 'Add an offering'}
              </button>
            </div>
            {skills && (
              <p className="ag-note">
                Import SKILL.md or plain text to edit instructions. Scripts, tools and linked files
                never run. Review imported text before enabling it.
              </p>
            )}
          </>
        )}
        {section === 'Channels' && (
          <div className="ag-library card">
            <h2>Analysis by channel</h2>
            <p>
              Shadow shows suggestions. Automatic also files high-confidence results under
              Auto-filed. Every message stays accessible. Off stops new analysis and cancels queued
              work.
            </p>
            <label className="ag-check">
              <input
                type="checkbox"
                checked={draft.consent}
                onChange={(e) => set({ ...draft, consent: e.target.checked })}
              />
              Allow OpenAI to process new messages on enabled channels
            </label>
            <p>
              API charges apply. We mask common phone numbers, email addresses and links. Other
              personal details may remain. Enabled skills, catalogue entries and opted-in
              corrections go to OpenAI. Keep secrets out of instructions.
            </p>
            {channels.map((c) => (
              <div key={c}>
                <strong>{names[c]}</strong>
                <select
                  aria-label={names[c] + ' analysis'}
                  value={draft.modes[c]}
                  onChange={(e) =>
                    set({ ...draft, modes: { ...draft.modes, [c]: e.target.value as Mode } })
                  }
                >
                  <option value="off">Off</option>
                  <option value="shadow">Shadow</option>
                  <option value="automatic">Automatic</option>
                </select>
              </div>
            ))}
          </div>
        )}
        {section === 'Test lab' && <Lab settings={draft} ready={initial.ready && parsed.success} />}
      </fieldset>
      {edit && (
        <Editor
          original={edit}
          items={'instructions' in edit ? draft.skills : draft.products}
          close={() => open(null)}
          apply={apply}
          remove={remove}
        />
      )}
    </div>
  )
}
function Editor({
  original,
  items,
  apply,
  close,
  remove,
}: {
  original: Skill | Product
  items: (Skill | Product)[]
  apply: (k: Skill | Product) => void
  close: () => void
  remove: (item: Skill | Product) => void
}) {
  const [item, set] = useState(original)
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  const exists = items.some((k) => k.id === item.id)
  const duplicate = items.some(
    (k) => k.id !== item.id && k.name.toLowerCase() === item.name.trim().toLowerCase(),
  )
  const result = ('instructions' in item ? skill : product).safeParse(item)
  return (
    <dialog className="ag-editor" ref={ref} onCancel={close} aria-label="Edit agent settings">
      <div className="ag-line">
        <h2>
          {exists ? 'Edit' : 'Add'} {'instructions' in item ? 'skill' : 'product'}
        </h2>
        <button aria-label="Close editor" onClick={close}>
          <X />
        </button>
      </div>
      <label>
        Name
        <input
          value={item.name}
          maxLength={72}
          onChange={(e) => set({ ...item, name: e.target.value })}
        />
      </label>
      <label>
        {'instructions' in item ? 'When to use this skill' : 'Description'}
        <textarea
          rows={2}
          value={item.description}
          maxLength={400}
          onChange={(e) => set({ ...item, description: e.target.value })}
        />
      </label>
      {'instructions' in item ? (
        <>
          <label>
            Instructions
            <textarea
              rows={6}
              value={item.instructions}
              onChange={(e) => set({ ...item, instructions: e.target.value })}
            />
          </label>
          <small>
            {item.instructions.length} / 2600 · Describe how to assess the message and what to
            include in advice.
          </small>
          <div className="ag-tags">
            {channels.map((c) => (
              <button
                key={c}
                aria-pressed={item.channels.includes(c)}
                onClick={() =>
                  set({
                    ...item,
                    channels: item.channels.includes(c)
                      ? item.channels.filter((x) => x !== c)
                      : [...item.channels, c],
                  })
                }
              >
                {names[c]}
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <label>
            Keywords or alternative names
            <input
              maxLength={240}
              value={item.terms}
              onChange={(e) => set({ ...item, terms: e.target.value })}
            />
          </label>
          <label>
            Pricing
            <input
              maxLength={100}
              value={item.price}
              onChange={(e) => set({ ...item, price: e.target.value })}
            />
          </label>
        </>
      )}
      <label className="ag-check">
        <input
          type="checkbox"
          checked={item.enabled}
          onChange={(e) => set({ ...item, enabled: e.target.checked })}
        />
        Enabled
      </label>
      {duplicate ? (
        <p role="alert">Choose a unique name.</p>
      ) : (
        !result.success && (
          <p>
            {String(result.error.issues[0]?.path[0])} · {result.error.issues[0]?.message}
          </p>
        )
      )}
      <div className="ag-line">
        {exists && (
          <button onClick={() => remove(original)}>
            <Trash2 />
            Remove
          </button>
        )}
        <button onClick={close}>Cancel</button>
        <button
          className="ag-main"
          disabled={!result.success || duplicate}
          onClick={() => result.success && apply(result.data)}
        >
          Apply changes
        </button>
      </div>
    </dialog>
  )
}
function Lab({ settings, ready }: { settings: AgentConfig; ready: boolean }) {
  const [channel, choose] = useState<MessageChannel>('email')
  const [text, type] = useState(
    'Could you quote for a new website with a booking form? We aim to launch in six weeks.',
  )
  const test = useMutation({
    mutationFn: () => api<Result>('test', { config: settings, channel, text }),
  })
  const enabled = settings.consent && settings.modes[channel] !== 'off' && ready
  return (
    <section className="ag-library card">
      <h2>Try a sample</h2>
      <p>
        Uses the current draft and a synthetic message. This makes one paid OpenAI request. No inbox
        entry or feedback is created.
      </p>
      <label>
        Sample channel
        <select
          value={channel}
          onChange={(e) => {
            test.reset()
            choose(e.target.value as MessageChannel)
          }}
        >
          {channels.map((c) => (
            <option key={c} value={c}>
              {names[c]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Sample message
        <textarea
          rows={4}
          maxLength={3800}
          value={text}
          onChange={(e) => {
            test.reset()
            type(e.target.value)
          }}
        />
      </label>
      {!enabled && <p>Check the OpenAI key, channel permissions and draft settings first.</p>}
      <button
        className="ag-main"
        onClick={() => test.mutate()}
        disabled={!enabled || !text.trim() || test.isPending}
      >
        {test.isPending ? 'Analysing…' : 'Test analysis'}
      </button>
      {test.error && <p role="alert">{test.error.message}</p>}
      {test.data && <Explanation result={test.data} />}
    </section>
  )
}

function Explanation({ result: r }: { result: Result }) {
  return (
    <div className="ag-result">
      <div className="ag-line">
        <Badge value={r.category} />
        <b>{r.score}/100</b>
        <small>
          {r.confidence} confidence {r.productName && ' · ' + r.productName}
        </small>
      </div>
      <p>{r.reason}</p>
      {r.evidence && <blockquote>“{r.evidence}”</blockquote>}
      <p>
        <b>Next step</b> {r.next}
      </p>
      {r.advice && <p>{r.advice}</p>}
      <details>
        <summary>Score & evidence</summary>
        {Object.entries(r.points).map(([name, n]) => (
          <div className="ag-line" key={name}>
            <span>{name}</span>
            <b>+{n}</b>
          </div>
        ))}
        {[r.requirements, r.budget, r.timeline, r.meeting].filter(Boolean).map((v, i) => (
          <blockquote key={i}>{v}</blockquote>
        ))}
        <small>
          {r.engine} · {r.tokens} tokens · {r.skills.join(' / ') || 'No additional skills'}
        </small>
      </details>
    </div>
  )
}
export function PendingAgent({ id }: { id: string }) {
  const [show, toggle] = useState(false)
  return (
    <>
      <button aria-expanded={show} onClick={() => toggle(!show)}>
        AI assessment
      </button>
      {show && <AgentCard id={id} />}
    </>
  )
}
export function AgentCard({ id, children }: { id: string; children?: React.ReactNode }) {
  const path = 'messages/' + id
  const client = useQueryClient()
  const item = useQuery({
    queryKey: ['desk', 'agent', id],
    queryFn: () => api<Assessment | null>(path),
    gcTime: 0,
    refetchInterval: (q) => (q.state.data && !q.state.data.finished ? 6000 : false),
  })
  const [editing, edit] = useState(false)
  const action = useMutation({
    mutationFn: (decision: Feedback | null) =>
      decision
        ? api(path + '/feedback', { decision, version: item.data?.version })
        : api(path + '/analyse', {}),
    onSuccess: () => {
      edit(false)
      void client.invalidateQueries({ queryKey: ['desk', 'agent'] })
      void client.invalidateQueries({ queryKey: ['desk', 'shadow'] })
    },
  })
  const data = item.data
  const f = data?.feedback
  if (item.isPending) return <p>Checking assessment…</p>
  if (item.error) return <p>Assessment unavailable. Your message is unchanged.</p>
  return (
    <div className="ag ag-card">
      <div className="ag-line">
        <Sparkles /> <b>AI assessment</b>
        {data && (
          <small>
            {data.mode === 'shadow' ? 'Shadow' : 'Automatic'} · Revision{' '}
            {data.revision ?? 'pending'}
          </small>
        )}
        <a href="#skills">
          Skills <ArrowUpRight size={14} />
        </a>
      </div>
      {data?.result ? (
        <>
          <Explanation result={data.result} />
          {f && (
            <p>
              <b>Reviewed</b> <Badge value={f.category} /> {f.outcome} {f.note}
            </p>
          )}
          {editing ? (
            <Decision
              data={data}
              busy={action.isPending}
              submit={(d) => action.mutate(d)}
              cancel={() => edit(false)}
            />
          ) : (
            <div className="ag-tags">
              <button disabled={action.isPending} onClick={() => edit(true)}>
                <ShieldCheck />
                {f ? 'Edit review' : 'Confirm or correct'}
              </button>
              {!f && (
                <button disabled={action.isPending} onClick={() => action.mutate(null)}>
                  Reanalyse with OpenAI
                </button>
              )}
            </div>
          )}
        </>
      ) : data && !data.finished ? (
        <p role="status">
          {data.issue || 'Queued for analysis. Check Settings → OpenAI if this persists.'}
        </p>
      ) : (
        <>
          <p>{data?.issue || 'No assessment yet. You can request one for this message.'}</p>
          <button disabled={action.isPending} onClick={() => action.mutate(null)}>
            {data ? 'Retry' : 'Analyse'} with OpenAI
          </button>
        </>
      )}
      {!editing && data?.result && isSale(f?.category ?? data.result.category) && children}
      {action.error && <p role="alert">{action.error.message}</p>}
    </div>
  )
}
function Decision({
  data,
  submit,
  cancel,
  busy,
}: {
  data: Assessment
  submit: (d: Feedback) => void
  cancel: () => void
  busy: boolean
}) {
  const settings = useSettings(data.business)
  const [d, set] = useState<Feedback>(
    data.feedback ?? {
      category: data.result!.category,
      product: data.result!.product,
      note: '',
      reuse: false,
      outcome: data.sale?.outcome ?? 'open',
      value: data.sale?.value ?? null,
    },
  )
  const products = settings.data?.config.products ?? []
  return (
    <div className="ag-decision">
      <div className="ag-split">
        <label>
          Correct category
          <select
            value={d.category}
            onChange={(e) => {
              const category = e.target.value as Category
              set({ ...d, category, ...(isSale(category) ? {} : { outcome: 'open', value: null }) })
            }}
          >
            {options()}
          </select>
        </label>
        <label>
          Matched offering
          <select value={d.product} onChange={(e) => set({ ...d, product: e.target.value })}>
            <option value="">Unassigned</option>
            {d.product && !products.some((p) => p.id === d.product) && (
              <option value={d.product}>Previous offering</option>
            )}
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        {isSale(d.category) && (
          <>
            <label>
              Deal outcome
              <select
                value={d.outcome}
                onChange={(e) => set({ ...d, outcome: e.target.value as Feedback['outcome'] })}
              >
                <option value="open">Open</option>
                <option value="won">Won</option>
                <option value="lost">Lost</option>
              </select>
            </label>
            <label>
              Deal value (£)
              <input
                type="number"
                min="0"
                step="0.01"
                value={d.value ?? ''}
                onChange={(e) =>
                  set({ ...d, value: e.target.value === '' ? null : Number(e.target.value) })
                }
              />
            </label>
          </>
        )}
      </div>
      <label>
        Review note
        <textarea
          rows={2}
          maxLength={320}
          value={d.note}
          onChange={(e) => set({ ...d, note: e.target.value })}
        />
      </label>
      <label className="ag-check">
        <input
          type="checkbox"
          checked={d.reuse}
          disabled={!data.result?.evidence}
          onChange={(e) => set({ ...d, reuse: e.target.checked })}
        />
        Use the masked quote and note as an OpenAI example for this channel
      </label>
      <div className="ag-tags">
        <button onClick={cancel}>Cancel</button>
        <button className="ag-main" disabled={busy} onClick={() => submit(d)}>
          Save AI review
        </button>
      </div>
    </div>
  )
}
const pct = (n: number, total: number) => (total ? Math.round((n / total) * 100) + '%' : '—')
const pounds = (n: number) => n.toLocaleString('en-GB', { style: 'currency', currency: 'GBP' })
export function AgentReport() {
  const report = useQuery({
    queryKey: ['desk', 'agent', 'stats'],
    queryFn: () => api<AgentStats>('stats'),
    gcTime: 0,
  })
  const s = report.data
  if (!s) return <p>{report.error?.message || 'Loading agent report…'}</p>
  return (
    <section className="ag card ag-report">
      <div className="ag-line">
        <Sparkles />
        <h2>Enquiry quality</h2>
        <a href="#skills">Manage skills ↗</a>
      </div>
      <p>
        Retained messages · {s.total} analysed · {s.queued} queued · {s.failed} unavailable ·{' '}
        {s.reviewed} reviewed
      </p>
      <div className="ag-metrics">
        {[
          ['Sales enquiries', s.sales],
          ['Buyer share', pct(s.sales, s.total)],
          ['Review agreement', pct(s.agree, s.reviewed)],
          ['Win rate', pct(s.won, s.lost + s.won)],
          ['Average AI score', s.total ? Math.round(s.scoreTotal / s.total) + '/100' : '—'],
          ['AI needs review', s.categories.review],
          ['Promotions', s.categories.promotion],
          ['Quarantine', s.categories.spam],
          ['Open value', pounds(s.value)],
          ['Won value', pounds(s.wonValue)],
          ['Mean reply time', s.minutes === null ? '—' : s.minutes + ' min'],
          ['Est. API cost', '$' + s.cost.toFixed(4)],
        ].map(([k, v]) => (
          <div key={k}>
            <small>{k}</small>
            <strong>{v}</strong>
          </div>
        ))}
      </div>
      <div className="ag-bars">
        {[
          {
            name: 'Channel · buyers / analysed',
            items: channels.map((c) => ({
              name: names[c],
              count: s.channels[c].sales,
              total: s.channels[c].total,
            })),
          },
          { name: 'Product demand', items: s.products.map((p) => ({ ...p, total: s.sales })) },
          {
            name: 'Categories',
            items: categoryKeys
              .map((c) => ({ name: categories[c], count: s.categories[c], total: s.total }))
              .filter((p) => p.count),
          },
        ].map((group, i) => (
          <div key={i}>
            <h3>{group.name}</h3>
            {!group.items.length && <p>No results yet</p>}
            {group.items.map((k) => (
              <div key={k.name}>
                <div className="ag-line">
                  <span>{k.name}</span>
                  <b>
                    {k.count}
                    {i === 0 ? ' / ' + k.total : ''}
                  </b>
                </div>
                <progress value={k.count} max={k.total || 1} />
              </div>
            ))}
          </div>
        ))}
      </div>
      <small>
        Counts include held messages and your corrections. Agreement compares product and category.{' '}
        {s.won} won · {s.lost} lost · Values use your entries. {s.responded} replies ·{' '}
        {s.tokens.toLocaleString()} tokens. Estimates cover saved results only
        {s.unknownCost ? ' · ' + s.unknownCost + ' missing usage records' : ''}.
      </small>
    </section>
  )
}
