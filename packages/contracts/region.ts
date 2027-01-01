import { z } from 'zod'
export const currencies = ['GBP', 'EUR', 'USD'] as const
export const languages = ['en-GB', 'fr-FR', 'ro-RO'] as const
export const currency = z.enum(currencies),
  language = z.enum(languages)
export type Currency = z.infer<typeof currency>
export type Language = z.infer<typeof language>
export type Region = { currency?: Currency | undefined; language?: Language | undefined }
export const languageNames = { 'en-GB': 'English', 'fr-FR': 'Français', 'ro-RO': 'Română' }
export const code = (r: Region) => r.currency ?? 'GBP'
export const moneyFor = (n: number, r: Region) =>
  new Intl.NumberFormat(r.language ?? 'en-GB', { style: 'currency', currency: code(r) }).format(
    n / 100,
  )
export const displayDate = (at: number, language: Language = 'en-GB') =>
  new Date(at).toLocaleDateString(language, { timeZone: 'Europe/London' })
export function byCurrency<T extends Region>(rows: T[]) {
  const groups = currencies.map((currency) => ({
    currency,
    rows: rows.filter((r) => code(r) === currency),
  }))
  return groups.filter((g) => g.rows.length || (!rows.length && g.currency === 'GBP'))
}
export const amounts = <T extends Region>(rows: T[], sum: (list: T[]) => number) =>
  byCurrency(rows)
    .map((g) => moneyFor(sum(g.rows), g))
    .join(' · ')
export function invoiceText(b: Region & { number: string; remaining: number; due: number }) {
  const amount = moneyFor(b.remaining, b),
    date = displayDate(b.due, b.language)
  switch (b.language) {
    case 'fr-FR':
      return (
        'Bonjour,\n\nLe solde de la facture ' +
        b.number +
        ' du montant de ' +
        amount +
        ' était dû le ' +
        date +
        '. Pourriez-vous confirmer la date de règlement prévue ? Si vous avez déjà payé, merci de nous le signaler.\n\nMerci.'
      )
    case 'ro-RO':
      return (
        'Bună ziua,\n\nFactura ' +
        b.number +
        ' are un sold de ' +
        amount +
        ', scadent la ' +
        date +
        '. Ne puteți confirma data plății? Dacă ați plătit deja, vă rugăm să ne anunțați.\n\nVă mulțumim.'
      )
    default:
      return (
        'Hello,\n\nOur records show ' +
        amount +
        ' outstanding on invoice ' +
        b.number +
        ', due ' +
        date +
        '. Could you confirm when we can expect payment? If you have already paid or have a question, please let us know.\n\nThank you.'
      )
  }
}
export function outstanding(r: Region & { remaining: number }) {
  const amount = moneyFor(r.remaining, r)
  return r.language === 'ro-RO'
    ? 'Sold de plată ' + amount
    : r.language === 'fr-FR'
      ? 'Reste à payer ' + amount
      : amount + ' outstanding'
}
