import { useState } from 'react'
import { csvKinds, type CsvKind, type Shared } from '../../packages/contracts/shared.ts'
import { columns, parseCSV, type Preview } from '../../packages/contracts/sheet.ts'
type Result = Partial<Preview> & { csv?: string }
export function Sheet({
  data,
  request,
  refresh,
}: {
  data: Shared
  request: (input: object) => Promise<Result>
  refresh: () => void
}) {
  const [kind, select] = useState<CsvKind>('Customers')
  const [csv, save] = useState(''),
    [header, head] = useState<string[]>([]),
    [mapping, map] = useState<Record<string, number>>({})
  const [preview, show] = useState<Preview | null>(null),
    [busy, set] = useState(false),
    [notice, tell] = useState('')
  const names = columns(kind, data.settings.pipeline)
  function clear() {
    show(null)
    head([])
    save('')
    map({})
    tell('')
  }
  async function run(fn: () => Promise<void>) {
    set(true)
    tell('')
    try {
      await fn()
    } catch (e) {
      tell((e as Error).message)
    } finally {
      set(false)
    }
  }
  async function load(file: File) {
    clear()
    if (file.size > 50000) throw Error('Choose a CSV file under 50 KB.')
    const raw = await file.text()
    const labels = parseCSV(raw)[0]!
    save(raw)
    head(labels)
    map(
      Object.fromEntries(
        names.flatMap((n) => {
          const i = labels.findIndex((l) => l.toLowerCase() === n.toLowerCase())
          return i < 0 ? [] : [[n, i]]
        }),
      ),
    )
  }
  const source = { kind, csv, mapping }
  return (
    <fieldset disabled={busy}>
      <div className="people-columns">
        <section className="card">
          <h3>Business records</h3>
          <select
            aria-label="Record type"
            value={kind}
            onChange={(e) => {
              clear()
              select(e.target.value as CsvKind)
            }}
          >
            {csvKinds.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
          <p>
            Exports include this business’s active customer profiles, sales opportunities or open
            follow-ups. Keep downloaded copies private.
          </p>
          <button
            onClick={() =>
              void run(async () => {
                const result = await request({ op: 'export', kind })
                const a = document.createElement('a'),
                  url = URL.createObjectURL(
                    new Blob([result.csv!], { type: 'text/csv;charset=utf-8' }),
                  )
                a.href = url
                a.download = 'desk-' + kind + '.csv'
                a.click()
                setTimeout(() => URL.revokeObjectURL(url), 1000)
              })
            }
          >
            Export CSV
          </button>
          <h3>Import history</h3>
          {data.batches.map((b) => (
            <div key={b.id} className="people-line">
              <strong>
                {b.kind} · {b.count}
              </strong>
              <small>{new Date(b.created).toLocaleString('en-GB')}</small>
              <button
                onClick={() => {
                  if (confirm('Remove unchanged records from this import?'))
                    void run(async () => {
                      await request({ op: 'undo', id: b.id })
                      clear()
                      refresh()
                      tell('Import reversed.')
                    })
                }}
              >
                Undo import
              </button>
            </div>
          ))}
        </section>
        <section className="card">
          <h2>Import {kind.toLowerCase()}</h2>
          <p>
            Choose a UTF-8 CSV with headings, up to 250 records and 50 KB. Map each field and check
            the preview. Import customers before deals or follow-ups. Use one unique customer email
            for each linked row.
          </p>
          {kind !== 'Customers' && (
            <p>
              Use YYYY-MM-DD for dates and YYYY-MM-DD HH:mm for UK times. Deal stages accept the
              configured labels or new, contacted, quoted, won and lost.
            </p>
          )}
          <input
            key={kind}
            type="file"
            accept=".csv,text/csv"
            aria-label="CSV file"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void run(() => load(file))
              e.target.value = ''
            }}
          />
          {notice && <p role="status">{notice}</p>}
          {csv && (
            <>
              {names.map((name) => (
                <label key={name}>
                  {name}
                  <select
                    value={mapping[name] ?? -1}
                    onChange={(e) => {
                      const next = { ...mapping }
                      show(null)
                      if (e.target.value === '-1') delete next[name]
                      else next[name] = Number(e.target.value)
                      map(next)
                    }}
                  >
                    <option value="-1">Skip</option>
                    {header.map((l, i) => (
                      <option key={i} value={i}>
                        {i + 1} · {l}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <button
                onClick={() =>
                  void run(async () => {
                    show((await request({ ...source, op: 'preview' })) as Preview)
                  })
                }
              >
                Preview import
              </button>
              {preview && (
                <>
                  <strong>
                    {preview.count} ready · {preview.rows.length - preview.count} skipped
                  </strong>
                  <div className="sh-options">
                    {preview.rows.map((r) => (
                      <small key={r.line}>
                        Row {r.line} · {r.name || 'Missing name'} · {r.result}
                      </small>
                    ))}
                  </div>
                  <button
                    className="primary"
                    disabled={!preview.count}
                    onClick={() =>
                      void run(async () => {
                        const result = await request({
                          ...source,
                          op: 'import',
                          confirm: preview.confirm,
                        })
                        clear()
                        tell('Imported ' + result.count + ' records.')
                        refresh()
                      })
                    }
                  >
                    Import ready rows
                  </button>
                </>
              )}
            </>
          )}
        </section>
      </div>
    </fieldset>
  )
}
