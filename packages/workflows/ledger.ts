import type { Board, Bill } from '../contracts/billing.ts'
import { fee, type Fee, type Books, type Entry } from '../contracts/commerce.ts'
import { code, byCurrency } from '../contracts/region.ts'
import { ukDay } from '../contracts/automation.ts'
import type { Period } from '../contracts/performance.ts'

export function inclusiveTax(b: Bill) {
  if (!b.lines) return null
  return b.lines.reduce(
    (sum, l) =>
      sum +
      (l.vat === 'none'
        ? 0
        : Math.round((l.unit * l.quantity * Number(l.vat)) / (100 + Number(l.vat)))),
    0,
  )
}
export function ledger(data: Board, fees: Fee[], p: Period): Books {
  if (data.mode !== p.mode) throw Error('Wrong mode')
  const rows: Entry[] = [],
    issues: string[] = []
  const clients = new Map(data.projects.map((v) => [v.id, v.client]))
  const all = new Map<string, Entry>()
  const within = (d: string) => d >= p.from && d <= p.to
  for (const bill of data.bills) {
    if (bill.status === 'draft') continue
    const id = bill.number || bill.id
    const base = {
      invoice: bill.id,
      number: bill.number,
      customer: clients.get(bill.project) ?? '',
      currency: code(bill),
      status: bill.status,
    }
    const record = (
      kind: Entry['kind'],
      reference: string,
      amount: number,
      date: string,
      tax: number | null = null,
    ) => {
      const key = kind + ':' + reference
      const row = { ...base, kind, reference, amount, date, tax }
      const prior = all.get(key)
      if (prior) {
        if (JSON.stringify(prior) !== JSON.stringify(row))
          issues.push(id + ' · conflicting reference ' + reference)
        return
      }
      all.set(key, row)
      if (within(date)) rows.push(row)
    }
    if (bill.issued || bill.created)
      record(
        'Invoice',
        bill.stripe || bill.id,
        bill.status === 'void' ? 0 : bill.amount,
        ukDay(bill.issued || bill.created),
        bill.status === 'void' ? 0 : inclusiveTax(bill),
      )
    else issues.push(id + ' · missing issue date')
    if (!base.customer || bill.error || bill.refundPending || bill.disputed)
      issues.push(id + ' · check customer, sync or dispute')
    const seen = new Map<string, number>()
    for (const m of bill.movements ?? []) {
      if (!m.at || !m.reference || !Number.isSafeInteger(m.amount) || !m.amount) {
        issues.push(id + ' · incomplete movement')
        continue
      }
      record(m.amount > 0 ? 'Payment' : 'Refund', m.reference, m.amount, ukDay(m.at))
      seen.set(m.reference, m.amount)
    }
    const amounts = [...seen.values()]
    if (
      amounts.filter((n) => n > 0).reduce((a, b) => a + b, 0) !== bill.paid ||
      amounts.filter((n) => n < 0).reduce((a, b) => a - b, 0) !== bill.refunded
    )
      issues.push(id + ' · refresh payment and refund history')
    for (const f of fees.filter((f) => f.invoice === bill.id)) {
      if (f.currency !== base.currency) {
        issues.push(id + ' · check fee currency')
        continue
      }
      record('Fee', f.reference, -f.amount, f.date)
    }
  }
  const totals = byCurrency(rows)
    .filter((g) => g.rows.length)
    .map((g) => {
      const sum = (k: Entry['kind']) =>
        g.rows.reduce((a, v) => a + (v.kind === k ? v.amount : 0), 0)
      const paid = sum('Payment'),
        refunded = -sum('Refund') || 0,
        fees = -sum('Fee') || 0
      return {
        currency: g.currency,
        invoiced: sum('Invoice'),
        paid,
        refunded,
        fees,
        net: paid - refunded - fees,
      }
    })
  return {
    mode: data.mode,
    rows: rows.sort(
      (a, b) => a.date.localeCompare(b.date) || a.reference.localeCompare(b.reference),
    ),
    issues,
    totals,
  }
}
function cell(value: string) {
  const safe = /^[=+@-]/.test(value.replace(/^[\s\p{Cc}]+/u, '')) ? "'" + value : value
  return '"' + safe.replaceAll('"', '""') + '"'
}
export function csv(books: Books) {
  const decimal = (n: number) => (n / 100).toFixed(2)
  return (
    [
      'mode,date,type,customer_id,invoice_id,invoice_number,reference,currency,amount,included_tax,status',
      ...books.rows.map(
        (r) =>
          [books.mode, r.date, r.kind, r.customer, r.invoice, r.number, r.reference, r.currency]
            .map(cell)
            .join(',') +
          ',' +
          decimal(r.amount) +
          ',' +
          (r.tax === null ? '' : decimal(r.tax)) +
          ',' +
          cell(r.status),
      ),
    ].join('\r\n') + '\r\n'
  )
}
export const header = 'date,type,invoice_id,reference,currency,amount'
// Restrict input to a simple six-column statement. The provider remains authoritative
// for money received. Only a matched invoice can acquire a new fee.
export function reconcile(data: Board, raw: string) {
  const [head, ...lines] = raw
    .trim()
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
  if (head !== header || !lines.length || lines.length > 300)
    throw Error('Use the statement header and 1 to 300 rows.')
  const fees = new Map<string, Fee>(),
    matches = new Set<string>()
  for (const [index, line] of lines.entries()) {
    const [date, kind, invoice, reference, currency, value, ...extra] = line.split(',')
    const issue = () => Error('Check statement row ' + (index + 2) + '. No changes saved.')
    if (extra.length || !value || !/^\d{1,6}\.\d{2}$/.test(value)) throw issue()
    const f = fee.safeParse({
      date,
      invoice,
      reference,
      currency,
      amount: Number(value.replace('.', '')),
    }).data
    const b = data.bills.find((v) => v.id === invoice)
    if (
      !f ||
      !b ||
      b.status === 'draft' ||
      code(b) !== currency ||
      !b.created ||
      f.date < ukDay(b.created) ||
      f.date > ukDay(Date.now())
    )
      throw issue()
    if (kind === 'Fee') {
      const prior = fees.get(f.reference)
      if (prior && JSON.stringify(prior) !== JSON.stringify(f)) throw issue()
      fees.set(f.reference, f)
    } else {
      if (
        !['Payment', 'Refund'].includes(kind ?? '') ||
        !b.movements?.some(
          (m) =>
            m.reference === reference &&
            ukDay(m.at) === date &&
            m.amount === (kind === 'Refund' ? -f.amount : f.amount),
        )
      )
        throw issue()
      matches.add(f.reference)
    }
  }
  return { fees: [...fees.values()], matched: matches.size }
}
