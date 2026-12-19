export const catalogue = 'studio-example-v1'
export const bands = [
  [250, 'Economic', '£250–£5,000'],
  [5000, 'Small', '£5,000–£15,000'],
  [15000, 'Medium', '£15,000–£40,000'],
  [40000, 'Large', '£40,000–£100,000'],
  [100000, 'Very large (Enterprise)', '£100,000+'],
] as const
export function price(services: string[], stated: string | null) {
  const manual = (priceNote: string) => ({ band: null, priceNote })
  if (!stated) return manual('Budget not provided')
  if (services.length !== 1 || services[0] !== 'AI automation')
    return manual('Review pricing for this service')
  const selected = bands.find(([, name, range]) =>
    [name, name.split(' (')[0], range].some((label) => label === stated.trim()),
  )
  if (selected || stated.trim() === 'Enterprise')
    return { band: selected?.[1] ?? bands[4][1], priceNote: 'Selected band · internal only' }
  const exact = /^(?:£|GBP\s*)\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\s*([kK])?$/.exec(
    stated.trim(),
  )
  if (!exact) return manual('Review range or currency')
  const amount =
    (Number(exact[1]!.replaceAll(',', '')) * 100 + Number((exact[2] ?? '').padEnd(2, '0'))) *
    (exact[3] ? 1000 : 1)
  if (!Number.isSafeInteger(amount)) return manual('Review amount')
  const band = bands.findLast(([min]) => amount >= min * 100)
  return band
    ? { band: band[1], priceNote: band[2] + ' · internal only' }
    : manual('Below catalogue minimum')
}
