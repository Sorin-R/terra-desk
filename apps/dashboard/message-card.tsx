import type { ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import './upwork.css'

const when = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/London',
})

type HeadingProps = {
  label: string
  tone: 'qualified' | 'review' | 'other' | 'pending'
  received: string
  subject: ReactNode
  reason?: ReactNode
  meta?: ReactNode
  children?: ReactNode
}

// Use the same heading in native disclosures and the full inbox reply view.
export function MessageHeading({
  label,
  tone,
  received,
  subject,
  reason,
  meta,
  children,
}: HeadingProps) {
  return (
    <>
      <span className="uw-meta">
        <span className={'uw-state uw-' + tone}>{label}</span>
        {meta}
        <time dateTime={received}>{when.format(new Date(received))} UK</time>
      </span>
      <strong className="uw-subject">{subject || 'No subject'}</strong>
      {reason && <span className="uw-reason">{reason}</span>}
      {children}
      <ChevronDown size={18} aria-hidden="true" />
    </>
  )
}
