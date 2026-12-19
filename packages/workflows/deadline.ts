import { DateTime } from 'luxon'
// Count eight open hours even across weekends and London clock changes.
export function deadline(received: Date, closures = process.env.CLOSED_DATES ?? '') {
  const closed = new Set(closures.split(',').map((s) => s.trim()))
  const start = DateTime.fromJSDate(received, { zone: 'Europe/London' })
  function after(hours: number) {
    let time = start,
      remaining = hours * 3600000
    for (let n = 0; n < 370; n++) {
      const open = time.startOf('day').plus({ hours: 9 })
      const end = open.plus({ hours: 8 })
      if (time < open) time = open
      if (time.weekday <= 5 && !closed.has(time.toISODate()!) && time < end) {
        const available = end.toMillis() - time.toMillis()
        if (remaining <= available) return time.plus(remaining).toJSDate()
        remaining -= available
      }
      time = time.plus({ days: 1 }).startOf('day')
    }
    throw Error('invalid_calendar')
  }
  return { due: after(8), warning: after(6) }
}
