import { useCallback, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  ArrowUpRight,
  BriefcaseBusiness,
  Check,
  FileText,
  CalendarClock,
  Sparkles,
} from 'lucide-react'
import { api } from './agent.tsx'
import {
  stages,
  stageNames,
  closed,
  catalogueRate,
  money,
  estimateTotal,
  type Opportunity,
  type Deal,
  type Draft,
  type Options,
  type Stage,
} from '../../packages/contracts/sales.ts'

export function useSaveDeal() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ item, deal }: { item: Opportunity; deal: Deal }) =>
      api('sales/' + item.id, {
        deal,
        revision: item.revision,
        assessment: item.assessment,
        settings: item.settings,
      }),
    onSettled: () => client.invalidateQueries({ queryKey: ['desk', 'agent'] }),
  })
}
export function StageChoice({
  stage,
  set,
  disabled = false,
  label = 'Deal stage',
}: {
  stage: Stage
  set: (s: Stage) => void
  disabled?: boolean
  label?: string
}) {
  return (
    <select
      aria-label={label}
      disabled={disabled}
      value={stage}
      onChange={(e) => set(e.target.value as Stage)}
    >
      {stages.map((s) => (
        <option value={s} key={s}>
          {stageNames[s]}
        </option>
      ))}
    </select>
  )
}
type Detail = { item: Opportunity; options: Options; enabled: boolean }
type Props = {
  assistantFirst: boolean
  returnToSales: (() => void) | undefined
  id: string
  canUse: boolean
  insert: (body: string) => void
}
export function SalesEditor(props: Props) {
  const revealed = useRef<string | null>(null)
  const revealDraft = useCallback(
    (button: HTMLButtonElement | null) => {
      if (!button || !props.assistantFirst || revealed.current === props.id) return
      revealed.current = props.id
      button.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    },
    [props.assistantFirst, props.id],
  )
  const detail = useQuery({
    queryKey: ['desk', 'agent', 'sales', props.id],
    queryFn: () => api<Detail>('sales/' + props.id),
    gcTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
  })
  if (detail.error) return <p role="alert">{detail.error.message}</p>
  if (!detail.data) return <p>Opening opportunity…</p>
  const { item } = detail.data
  return (
    <Tools
      key={item.id + '-' + item.revision + '-' + item.assessment + '-' + item.settings}
      revealDraft={revealDraft}
      {...props}
      {...detail.data}
    />
  )
}
function Tools({
  item,
  options,
  enabled,
  canUse,
  insert,
  returnToSales,
  revealDraft,
}: Detail & Props & { revealDraft: (button: HTMLButtonElement | null) => void }) {
  const [state, set] = useState(item.deal)
  const [kind, choose] = useState<Draft['kind']>(item.lastReply ? 'followup' : 'reply')
  const priced = kind === 'estimate' || kind === 'quote'
  const [memory, remember] = useState(options.memory)
  const [rate, price] = useState<number | null>(catalogueRate(item.price))
  const [units, quantity] = useState(1)
  const [approved, approve] = useState(false)
  const [saved, show] = useState(false)
  const [copyIssue, setCopyIssue] = useState(false)
  const save = useSaveDeal()
  const draft = useMutation({
    mutationFn: () =>
      api<Draft>('sales/' + item.id + '/draft', {
        kind,
        memory,
        revision: item.revision,
        assessment: item.assessment,
        settings: item.settings,
        rate: priced ? rate : null,
        units: priced ? units : 1,
      }),
  })
  const total = estimateTotal(rate, units)
  const dirty = JSON.stringify(state) !== JSON.stringify(item.deal)
  const busy = draft.isPending || save.isPending
  function reset() {
    draft.reset()
    approve(false)
    show(false)
    setCopyIssue(false)
  }
  const readonly = options.pricing === 'catalogue'
  const permitted = enabled && options.drafting && !closed(item.deal.stage) && !item.archived
  return (
    <section className="sales-editor">
      <div className="ag-line">
        <BriefcaseBusiness />
        <b>Sales assistant</b>
        <a
          href="#sales"
          onClick={
            returnToSales
              ? (event) => {
                  event.preventDefault()
                  returnToSales()
                }
              : undefined
          }
        >
          Sales pipeline <ArrowUpRight size={15} />
        </a>
      </div>
      <p>
        {item.product || 'Offering unassigned'} · {stageNames[item.deal.stage]} ·{' '}
        {item.deal.value === null ? 'No value set' : money(item.deal.value)}
      </p>
      <details className="deal-edit">
        <summary>
          <CalendarClock size={15} /> Edit opportunity & follow-up
        </summary>
        <div className="sales-fields">
          <label>
            Stage
            <StageChoice
              stage={state.stage}
              set={(stage) =>
                set({
                  ...state,
                  stage,
                  remind: closed(stage) ? null : state.remind,
                })
              }
            />
          </label>
          <label>
            Opportunity value (£)
            <input
              type="number"
              min="0"
              step="0.01"
              value={state.value ?? ''}
              onChange={(e) =>
                set({
                  ...state,
                  value: e.target.value === '' ? null : Number(e.target.value),
                })
              }
            />
          </label>
          <label>
            Next follow-up
            <input
              type="date"
              disabled={closed(state.stage)}
              value={state.remind ?? ''}
              onChange={(e) => set({ ...state, remind: e.target.value || null })}
            />
          </label>
        </div>
        <label>
          Private deal notes
          <textarea
            rows={2}
            maxLength={1500}
            value={state.note}
            onChange={(e) => set({ ...state, note: e.target.value })}
          />
        </label>
        <div className="ag-line">
          <button disabled={!dirty || busy} onClick={() => save.mutate({ item, deal: state })}>
            <Check />
            Save opportunity
          </button>
          <small>Notes stay on this installation.</small>
        </div>
        {save.error && <p role="alert">{save.error.message}</p>}
      </details>
      {item.quote && (
        <details>
          <summary>Latest estimate or quotation</summary>
          <p className="sales-letter">{item.quote}</p>
        </details>
      )}
      {!permitted ? (
        <p>
          {item.archived || closed(item.deal.stage)
            ? 'Reopen the opportunity to prepare a draft.'
            : 'Check Sales preferences and OpenAI channel settings to enable drafts.'}
        </p>
      ) : (
        <>
          <fieldset className="ag-plain" disabled={busy}>
            <div className="ag-tags">
              {(['reply', 'estimate', 'quote', 'followup'] as const).map((k) => (
                <button
                  key={k}
                  aria-pressed={kind === k}
                  disabled={(k === 'estimate' || k === 'quote') && options.pricing === 'disabled'}
                  onClick={() => {
                    reset()
                    choose(k)
                  }}
                >
                  {k === 'reply'
                    ? 'Reply'
                    : k === 'estimate'
                      ? 'Estimate'
                      : k === 'quote'
                        ? 'Quotation'
                        : 'Follow-up'}
                </button>
              ))}
            </div>
            {priced && (
              <>
                <p>
                  {item.product
                    ? 'Catalogue price · ' + (item.price || 'On request')
                    : 'Assign an enabled product in the AI review to prepare a quote.'}
                </p>
                <div className="sales-fields">
                  <label>
                    Unit price (£)
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      disabled={readonly}
                      value={rate ?? ''}
                      onChange={(e) => {
                        reset()
                        price(e.target.value === '' ? null : Number(e.target.value))
                      }}
                    />
                  </label>
                  <label>
                    Quantity
                    <input
                      type="number"
                      min="1"
                      max="9999"
                      step="1"
                      disabled={readonly}
                      value={units || ''}
                      onChange={(e) => {
                        reset()
                        quantity(Number(e.target.value))
                      }}
                    />
                  </label>
                  <label>
                    {kind === 'quote' ? 'Quoted total' : 'Estimate total'}
                    <strong>{total === null ? 'Price required' : money(total)}</strong>
                  </label>
                </div>
                {readonly && total === null && (
                  <p>Set an exact GBP price in Skills → Catalogue first.</p>
                )}
              </>
            )}
            {options.memory && (
              <label className="ag-check">
                <input
                  type="checkbox"
                  checked={memory}
                  onChange={(e) => {
                    reset()
                    remember(e.target.checked)
                  }}
                />
                Include up to four earlier exchanges with this customer
              </label>
            )}
            <p>
              OpenAI receives masked text and relevant skills. Charges apply. Check all details
              before sending.
            </p>
            <button
              ref={revealDraft}
              className="ag-main"
              disabled={dirty || (priced && (total === null || !item.product))}
              onClick={() => {
                reset()
                draft.mutate()
              }}
            >
              <Sparkles />
              {draft.isPending
                ? 'Writing…'
                : kind === 'quote'
                  ? 'Draft quotation'
                  : priced
                    ? 'Draft estimate'
                    : kind === 'reply'
                      ? 'Draft reply'
                      : 'Draft follow-up'}
            </button>
            {dirty && <small> Save the opportunity before generating a draft.</small>}
          </fieldset>
          {draft.error && <p role="alert">{draft.error.message}</p>}
          {draft.data && (
            <div className="sales-output">
              <div className="ag-line">
                <FileText />
                <b>Suggested text</b>
                <small>
                  {draft.data.context} earlier {draft.data.context === 1 ? 'exchange' : 'exchanges'}{' '}
                  · {draft.data.engine}
                </small>
              </div>
              <p className="sales-letter">{draft.data.body}</p>
              {priced && (
                <label className="ag-check">
                  <input
                    type="checkbox"
                    checked={approved}
                    onChange={(e) => approve(e.target.checked)}
                  />
                  I have checked the {kind === 'quote' ? 'quotation' : 'estimate'} scope and price
                  of {money(draft.data.total!)}
                </label>
              )}
              <div className="ag-tags">
                <button
                  className="ag-main"
                  disabled={priced && !approved}
                  onClick={async () => {
                    if (canUse) {
                      insert(draft.data!.body)
                      show(true)
                    } else {
                      try {
                        await navigator.clipboard.writeText(draft.data!.body)
                        show(true)
                      } catch {
                        show(false)
                        setCopyIssue(true)
                      }
                    }
                  }}
                >
                  {canUse ? 'Use in local draft' : 'Copy draft'}
                </button>
                {priced && (
                  <button
                    disabled={!approved || busy}
                    onClick={() =>
                      save.mutate({
                        item,
                        deal: { ...state, value: draft.data!.total },
                      })
                    }
                  >
                    Set as deal value
                  </button>
                )}
              </div>
              {copyIssue && !saved && (
                <p role="alert">Clipboard unavailable. Select the draft text to copy it.</p>
              )}
              {saved && (
                <p role="status">
                  {canUse
                    ? 'Inserted below. Review and preview before sending.'
                    : 'Copied. Nothing was sent.'}
                </p>
              )}
              {!canUse && (
                <p>
                  Direct replies are unavailable for this message. Check the latest conversation and
                  channel rules.
                </p>
              )}
            </div>
          )}
        </>
      )}
    </section>
  )
}
