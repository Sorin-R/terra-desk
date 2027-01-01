import type { CsvKind, Pipeline } from './shared.ts'

export function columns(kind: CsvKind, p: Pipeline) {
  if (kind === 'Customers') return ['Name', 'Email', 'Company']
  if (kind === 'Follow-ups') return ['Email', 'Details', 'Due UK']
  return [
    'Email',
    'Title',
    'Stage',
    'Value GBP',
    'Remind',
    'Lost reason',
    ...p.fields.map((f) => 'Field / ' + f.name),
  ]
}
export function parseCSV(input: string) {
  const text = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const rows: string[][] = []
  let row: string[] = [],
    field = '',
    quoted = false,
    after = false
  function cell() {
    row.push(field.trim())
    field = ''
    after = false
    if (row.length > 50) throw Error('Limit the file to 50 columns.')
  }
  function line() {
    cell()
    if (row.some(Boolean)) rows.push(row)
    row = []
    if (rows.length > 251) throw Error('Import up to 250 rows at a time.')
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    if (quoted) {
      if (ch !== '"') field += ch
      else if (text[i + 1] === '"') {
        field += '"'
        i++
      } else {
        quoted = false
        after = true
      }
    } else if (ch === ',') cell()
    else if (ch === '\n') line()
    else if (after) {
      if (!/\s/.test(ch)) throw Error('Unexpected text after closing quote.')
    } else if (ch === '"') {
      if (field) throw Error('Quote must start a cell.')
      quoted = true
    } else field += ch
  }
  if (quoted) throw Error('Close the final quoted field.')
  line()
  if (rows.length < 2 || !rows[0]?.length) throw Error('Include a header and at least one record.')
  return rows
}
export function portable(rows: string[][]) {
  return (
    '\uFEFF' +
    rows
      .map((row) =>
        row
          .map((value) => {
            const text =
              /^[\s\p{Cc}]*[=+@\-＝＋＠－]/u.test(value) || /^[\t\r\n]/.test(value)
                ? "'" + value
                : value
            return '"' + text.replaceAll('"', '""') + '"'
          })
          .join(','),
      )
      .join('\r\n') +
    '\r\n'
  )
}
export type Preview = {
  rows: { line: number; name: string; result: string }[]
  count: number
  confirm: string
}
