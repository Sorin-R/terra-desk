import Color from 'colorjs.io'

export const palette = {
  background: 'Background',
  surface: 'Field colour',
  ink: 'Text',
  accent: 'Button',
  buttonInk: 'Button text',
}
export type ColourKey = keyof typeof palette
export const colourKeys = Object.keys(palette) as ColourKey[]

// The editor keeps the original notation. The native picker needs opaque
// six-digit sRGB, even when the actual colour uses alpha or a wider gamut.
const bareHex = /^(?:[a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})$/i
const literal =
  /^(?:#[a-f\d]{3,8}|[a-z]+|(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch|color)\([a-z\d%.,+ /-]+\))$/i
function convert(value: string) {
  const parts = /^(hsv|hsb|cmyk)\(([\d.% ,]+)\)$/i.exec(value)
  if (!parts) return value
  const numbers = parts[2]!.trim().split(/\s*,\s*|\s+/)
  if (!numbers.every((n) => /^(?:\d+\.?\d*|\.\d+)%?$/.test(n))) return ''
  const values = numbers.map(parseFloat)
  if (parts[1]!.toLowerCase() === 'cmyk') {
    if (values.length !== 4 || values.some((n) => n > 100)) return ''
    const rgb = values
      .slice(0, 3)
      .map((n) => Math.round(255 * (1 - n / 100) * (1 - values[3]! / 100)))
    return 'rgb(' + rgb.join(' ') + ')'
  }
  if (
    values.length !== 3 ||
    numbers[0]!.endsWith('%') ||
    values[0]! > 360 ||
    values[1]! > 100 ||
    values[2]! > 100
  )
    return ''
  return new Color('hsv', values as [number, number, number]).to('srgb').toString({ format: 'hex' })
}
export function parseColour(raw: string) {
  if (raw.length > 128) return null
  const value = raw.trim()
  try {
    const css = bareHex.test(value) ? '#' + value : convert(value)
    if (!literal.test(css)) return null
    const c = new Color(css)
    if (c.coords.some((n) => n !== null && !Number.isFinite(n))) return null
    const hex = c.to('srgb').toString({ format: 'hex', collapse: false, alpha: false })
    if (!/^#[\da-f]{6}$/i.test(hex)) return null
    return { css, hex }
  } catch {
    return null
  }
}
