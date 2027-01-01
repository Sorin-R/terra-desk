import { DateTime } from 'luxon'
import type { Calendar } from '../contracts/shared.ts'
import { zone } from '../contracts/today.ts'
import type { Article } from '../contracts/support.ts'
import type { Example, Note, Practice } from '../contracts/phone.ts'
import { candidates, grounded } from './support.ts'

export function staffed(c: Calendar, now: number) {
  const t = DateTime.fromMillis(now, { zone }),
    time = t.toFormat('HH:mm')
  return (
    c.days.includes(t.weekday) &&
    !c.holidays.includes(t.toISODate()!) &&
    time >= c.start &&
    time < c.end
  )
}
const caution =
  /\b(appointments?|book\w*|cancel\w*|reserv\w*|availability|available|confirm\w*|guarantee\w*|pay\w*|price\w*|quote\w*|refund\w*|account\w*|password\w*|medical|legal|advice|urgent|emergenc\w*|danger|ambulance|police|fire)\b|https?:|@|[£$€]/i
export function suitable(a: Article) {
  return (
    a.kind === 'FAQ' &&
    a.audience === 'Customers' &&
    a.approved &&
    a.answer.length <= 320 &&
    !caution.test(a.question + ' ' + a.answer) &&
    !/[<>\p{Cc}]/u.test(a.answer)
  )
}
export type Step = 'start' | 'menu' | 'speech' | 'transfer' | 'confirm'
type Turn = { next: Exclude<Step, 'start'> | 'end' | 'callback'; say: string; note: Note | null }
type Context = { open: boolean; staff: boolean; sources: Article[]; now: number }
type Input = {
  Digits?: string
  SpeechResult?: string
  Confidence?: string
  DialCallStatus?: string
}
const emergency =
  'This line cannot handle emergencies. For immediate danger, contact local emergency services directly.'
const offer =
  'Press 1 to request a human callback on this number and store your number and any message for up to seven days. Otherwise hang up. No time or appointment is guaranteed.'
const manual = (reason: string): Note => ({
  topic: 'Human callback',
  reason,
  uncertain: true,
  words: '',
})
const finish = (say: string): Turn => ({ next: 'end', say, note: null })
const ask = (why: string, note: Note): Turn => ({ next: 'confirm', say: why + ' ' + offer, note })

function assessSpeech(input: Input, ctx: Context): Turn {
  const raw = input.SpeechResult?.replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim() ?? ''
  const confidence = input.Confidence
  if (input.Digits === '0') return handoff(ctx)
  if (input.Digits || !raw) return ask('No clear request received.', manual('No speech captured.'))
  if (/\b(emergency|danger|urgent|ambulance|fire|police|injured|emergencies)\b/i.test(raw))
    return finish(emergency)
  if (
    raw.length > 400 ||
    /\d(?:[\s.-]*\d){5}|@|\b(pin|password|credit card|bank|passcode)\b/i.test(raw)
  )
    return ask(
      'Please share details only with a person.',
      manual('Message withheld. Check details personally.'),
    )
  if (!confidence || !/^(0(\.\d+)?|1(\.0+)?)$/.test(confidence) || Number(confidence) < 0.85)
    return ask('I could not verify what I heard.', {
      ...manual('Missing or low recognition confidence.'),
      words: raw,
    })
  if (/\b(person|operator|human|agent|staff|someone|representative)\b/i.test(raw))
    return handoff(ctx)
  const answer = grounded(
    candidates(ctx.sources.filter(suitable), 'Customers', raw, ctx.now),
    undefined,
    ctx.now,
  )
  if (answer.text && !caution.test(raw))
    return ask(answer.text, {
      topic: 'FAQ follow-up',
      reason: answer.reason,
      words: raw,
      uncertain: false,
    })
  const topic = /\b(appointment|book\w*|reschedule|availability)\b/i.test(raw)
    ? 'Appointment enquiry'
    : /\b(quote|estimate|project|proposal)\b/i.test(raw)
      ? 'Potential lead'
      : /\b(help|repair|support|fault|problem|broken)\b/i.test(raw)
        ? 'Support request'
        : 'Unclassified'
  return ask('A person needs to check this.', {
    topic,
    words: raw,
    reason: 'No single approved phone answer. Verify the request.',
    uncertain: true,
  })
}
function handoff(ctx: Context): Turn {
  return ctx.open && ctx.staff
    ? { next: 'transfer', say: 'I will try the team now.', note: null }
    : ask('No team line is available now.', manual('Handover unavailable.'))
}
export function turn(step: Step, input: Input, ctx: Context, pending: Note | null = null): Turn {
  switch (step) {
    case 'start':
      return {
        next: 'menu',
        note: null,
        say:
          'You have reached the automated test receptionist. ' +
          emergency +
          (ctx.open ? '' : ' The office is closed.') +
          ' Press zero for the team, or two for a callback without speaking. Press one to agree to Twilio transcribing your question and temporary storage for up to ten minutes. Do not share sensitive information. Hang up to exit.',
      }
    case 'menu':
      if (input.Digits === '0') return handoff(ctx)
      if (input.Digits === '2') return ask('', manual('Keypad request.'))
      if (input.Digits === '1')
        return {
          next: 'speech',
          note: null,
          say: 'Ask one short question now, or press zero for the team.',
        }
      return finish('Goodbye.')
    case 'speech':
      return assessSpeech(input, ctx)
    case 'transfer':
      return input.DialCallStatus === 'completed'
        ? finish('Goodbye.')
        : ask('The team could not be reached.', manual('Transfer did not connect.'))
    case 'confirm':
      return pending && input.Digits === '1'
        ? {
            next: 'callback',
            say: 'Your request has been saved for human review. Goodbye.',
            note: pending,
          }
        : finish('No callback requested. Goodbye.')
  }
}

export function practise(a: Example, sources: Article[], now: number): Practice {
  const ctx = { open: a.open, staff: a.staff, sources, now }
  const lines: string[] = []
  let result = turn('start', {}, ctx)
  lines.push(result.say)
  while (result.next !== 'end' && result.next !== 'callback') {
    const step = result.next
    const input: Input =
      step === 'menu'
        ? { Digits: a.entry }
        : step === 'speech'
          ? { SpeechResult: a.speech, Confidence: String(a.confidence) }
          : step === 'transfer'
            ? { DialCallStatus: a.connected ? 'completed' : 'busy' }
            : { Digits: a.confirm ? '1' : '' }
    result = turn(step, input, ctx, result.note)
    lines.push(result.say)
  }
  return { lines, note: result.note, callback: result.next === 'callback' }
}
function xml(text: string) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}
export function reply(turn: Turn, base: string, staff: string) {
  const say = '<Say language="en-GB">' + xml(turn.say) + '</Say>'
  const action = ' action="' + xml(base + turn.next) + '" method="POST"'
  let body = say + '<Hangup/>'
  if (turn.next === 'transfer' && staff)
    body =
      say + '<Dial' + action + ' timeout="15" timeLimit="120">' + xml(staff) + '</Dial><Hangup/>'
  else if (turn.next === 'menu' || turn.next === 'speech' || turn.next === 'confirm') {
    const input =
      turn.next === 'speech'
        ? 'input="speech dtmf" language="en-GB" speechTimeout="auto"'
        : 'input="dtmf"'
    // Finish the disclosure before accepting a key. Only the speech prompt allows interruption.
    const listen = turn.next === 'speech'
    body =
      (listen ? '' : say) +
      '<Gather' +
      action +
      ' ' +
      input +
      ' numDigits="1" timeout="5" actionOnEmptyResult="true">' +
      (listen ? say : '') +
      '</Gather><Hangup/>'
  }
  return '<Response>' + body + '</Response>'
}
