import { crc32, inflateSync, deflateSync } from 'node:zlib'

function check(ok: boolean) {
  if (!ok) throw Error('Invalid attachment')
}
export function recording(encoded: string) {
  const a = Buffer.from(encoded, 'base64')
  check(a.length > 44 && a.length <= 1920044 && a.length % 2 === 0)
  check(
    a.toString('latin1', 0, 4) === 'RIFF' &&
      a.readUInt32LE(4) === a.length - 8 &&
      a.toString('latin1', 8, 16) === 'WAVEfmt ',
  )
  check(
    a.readUInt32LE(16) === 16 &&
      a.readUInt16LE(20) === 1 &&
      a.readUInt16LE(22) === 1 &&
      a.readUInt32LE(24) === 16000 &&
      a.readUInt32LE(28) === 32000 &&
      a.readUInt16LE(32) === 2 &&
      a.readUInt16LE(34) === 16 &&
      a.toString('latin1', 36, 40) === 'data' &&
      a.readUInt32LE(40) === a.length - 44,
  )
  return new Blob([new Uint8Array(a)], { type: 'audio/wav' })
}
function chunk(tag: string, bytes: Buffer) {
  const out = Buffer.alloc(bytes.length + 12)
  out.writeUInt32BE(bytes.length)
  out.write(tag, 4)
  bytes.copy(out, 8)
  out.writeUInt32BE(crc32(out.subarray(4, -4)), out.length - 4)
  return out
}
export function checkFile(name: string, type: string, encoded: string) {
  const data = Buffer.from(encoded, 'base64')
  check(
    data.length > 0 && data.length <= 1048576 && /^[\p{L}\p{N} _-]{1,90}\.(png|txt)$/iu.test(name),
  )
  if (type === 'text/plain') {
    check(/\.txt$/i.test(name) && data.length <= 65536)
    const text = new TextDecoder('utf-8', { fatal: true }).decode(data)
    check(!!text.trim() && !/\p{Cc}/u.test(text.replace(/[\r\n\t]/g, '')))
    return data.toString('base64')
  }
  const sig = data.subarray(0, 8)
  check(type === 'image/png' && /\.png$/i.test(name) && sig.toString('hex') === '89504e470d0a1a0a')
  let offset = 8,
    done = false
  const parts: Buffer[] = []
  const header = data.subarray(16, 29)
  while (offset < data.length) {
    const n = data.readUInt32BE(offset),
      end = offset + 12 + n
    check(end <= data.length && !done)
    const tag = data.toString('latin1', offset + 4, offset + 8)
    check(data.readUInt32BE(end - 4) === crc32(data.subarray(offset + 4, end - 4)))
    if (offset === 8) check(tag === 'IHDR' && n === 13)
    else if (tag === 'IDAT') parts.push(data.subarray(offset + 8, end - 4))
    else if (tag === 'IEND') {
      check(n === 0)
      done = true
    } else check(/^[a-z]/.test(tag))
    offset = end
  }
  const w = header.readUInt32BE(0),
    h = header.readUInt32BE(4),
    channels = header[9] === 6 ? 4 : 3
  check(
    done &&
      w > 0 &&
      h > 0 &&
      w <= 1600 &&
      h <= 1600 &&
      header[8] === 8 &&
      (header[9] === 6 || header[9] === 2) &&
      header.readUIntBE(10, 3) === 0,
  )
  const stride = 1 + w * channels
  const pixels = inflateSync(Buffer.concat(parts), { maxOutputLength: h * stride })
  check(pixels.length === h * stride)
  for (let i = 0; i < pixels.length; i += stride) check(pixels[i]! <= 4)
  // Rebuild the image without metadata, embedded thumbnails or trailing content.
  return Buffer.concat([
    sig,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ]).toString('base64')
}
