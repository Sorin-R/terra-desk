export const folderName = 'Pilot'
export const controlled = 'pilot@studio.example'
export type PilotStatus = {
  case_id: string
  message_id: string
  requested: boolean
  pause: string | null
  manual: string | null
  grade: string | null
  mode: 'off' | 'shadow' | 'controlled'
  version: number
  selected: boolean | null
}
export type PilotDetails = PilotStatus & {
  outbound: string | null
  accepted: string | null
  events: { kind: string; received: string; text: string }[]
}
export type PilotReport = {
  mode: PilotStatus['mode']
  version: number
  online: boolean
  cases: (PilotStatus & {
    received: string
    due: string
    revision: number
    corrections: number
    delivery: string | null
    responded: string | null
    missed: boolean
    cost: string | null
    state: string
  })[]
}
export function eligible(p: PilotStatus) {
  return p.requested && !p.pause && !p.manual
}
export function canReply(p: PilotStatus) {
  return (
    eligible(p) &&
    (p.grade === 'checked' || p.grade === 'corrected') &&
    p.mode === 'controlled' &&
    p.selected === true
  )
}
