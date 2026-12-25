import { logoSize } from '../../packages/contracts/setup.ts'

export async function loadLogo(file: File) {
  if (
    !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ||
    !file.size ||
    file.size > 1024 * 1024
  )
    throw Error()
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  const mark = String.fromCharCode(...bytes)
  if (!(
    mark.startsWith('\x89PNG\r\n\x1a\n') ||
    mark.startsWith('\xff\xd8\xff') ||
    (mark.startsWith('RIFF') && mark.slice(8) === 'WEBP')
  ))
    throw Error()
  const bitmap = await createImageBitmap(file)
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 16_777_216) throw Error()
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = logoSize
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error()
    const scale = logoSize / Math.max(bitmap.width, bitmap.height)
    const width = bitmap.width * scale,
      height = bitmap.height * scale
    ctx.drawImage(bitmap, (logoSize - width) / 2, (logoSize - height) / 2, width, height)
    const pixels = ctx.getImageData(0, 0, logoSize, logoSize).data
    let raw = ''
    for (let i = 0; i < pixels.length; i += 4096)
      raw += String.fromCharCode(...pixels.subarray(i, i + 4096))
    return btoa(raw)
  } finally {
    bitmap.close()
  }
}
