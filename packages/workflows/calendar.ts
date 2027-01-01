import { z } from 'zod'
import type { Google, Block } from '../contracts/visits.ts'

const events = z.object({
  busy: z.array(
    z.object({ start: z.iso.datetime({ offset: true }), end: z.iso.datetime({ offset: true }) }),
  ),
  errors: z.array(z.unknown()).max(0).optional(),
})
export async function busyTimes(config: Google, range: Block): Promise<Block[]> {
  const post = async (
    url: string,
    body: URLSearchParams | string,
    headers: Record<string, string> = {},
  ) => {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    })
    if (!response.ok) throw Error('Unavailable')
    return response.json()
  }
  const auth = await post(
    'https://oauth2.googleapis.com/token',
    new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: config.client,
      client_secret: config.secret,
      refresh_token: config.refresh,
    }),
  )
  const token = z.object({ access_token: z.string().min(1) }).parse(auth).access_token
  const result = await post(
    'https://www.googleapis.com/calendar/v3/freeBusy',
    JSON.stringify({
      timeMin: new Date(range.start).toISOString(),
      timeMax: new Date(range.end).toISOString(),
      items: [{ id: config.calendar }],
    }),
    { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
  )
  const data = z.object({ calendars: z.record(z.string(), events) }).parse(result)
  const calendar = data.calendars[config.calendar]
  if (!calendar?.busy) throw Error('Calendar unavailable')
  return calendar.busy.map((b) => {
    const start = Date.parse(b.start),
      end = Date.parse(b.end)
    if (!(start < end)) throw Error('Invalid calendar interval')
    return { start, end }
  })
}
