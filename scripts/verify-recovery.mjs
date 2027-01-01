// Runs offline against the encrypted rows and key files from a disposable restore.
import { readFileSync } from 'node:fs'
import { createDecipheriv } from 'node:crypto'

function readKey(path) {
  const value = readFileSync(path, 'utf8')
  if (!/^[a-f0-9]{64}$/.test(value)) throw Error()
  return Buffer.from(value, 'hex')
}

function open(key, hex, context) {
  const value = Buffer.from(hex, 'hex')
  const decipher = createDecipheriv('aes-256-gcm', key, value.subarray(0, 12))
  decipher.setAAD(Buffer.from(context))
  decipher.setAuthTag(value.subarray(-16))
  return Buffer.concat([decipher.update(value.subarray(12, -16)), decipher.final()]).toString()
}

try {
  readKey('api/session')
  readKey('api/webhook')
  const data = readKey('data/key')
  const shadow = readKey('shadowdata/key')
  let owners = 0
  let enquiries = 0
  let settings = 0
  let billing = 0
  for (const line of readFileSync('records', 'utf8').trim().split(/\r?\n/)) {
    const [id, payload, secret] = line.split('|')
    if (id === 'owner') {
      const login = JSON.parse(open(data, payload, 'browser-owner-v1'))
      if (!login.email || !login.salt || !login.digest) throw Error()
      if (!/^[A-Z2-7]{32}$/.test(open(data, secret, 'mfa'))) throw Error()
      owners++
    } else if (id.startsWith('bill:') || id.startsWith('billing-keys:')) {
      const record = JSON.parse(open(shadow, payload, 'hostinger:' + id))
      if (id.startsWith('bill:')) {
        if (record.id !== id.split(':')[2] || record.kind !== secret) throw Error()
      } else if (!record.key || !record.signing) throw Error()
      billing++
    } else if (id.startsWith('setup:')) {
      const profile = JSON.parse(open(shadow, payload, 'hostinger:' + id))
      if (!profile.card || typeof profile.card.logo !== 'string' || !Array.isArray(profile.checked) || !Number.isInteger(profile.step)) throw Error()
      settings++
    } else if (id === 'agent-settings' || id.startsWith('agent-settings:')) {
      const config = JSON.parse(open(shadow, payload, 'hostinger:' + id))
      if (!Array.isArray(config.products) || !Array.isArray(config.skills)) throw Error()
      settings++
    } else {
      JSON.parse(open(shadow, payload, 'hostinger:' + id))
      enquiries++
    }
  }
  if (owners !== 1) throw Error()
  console.log('Verified restored owner and 2FA. Enquiries decrypted: ' + enquiries)
  console.log('Billing records and credentials decrypted: ' + billing)
  console.log('Business configurations decrypted: ' + settings)
} catch {
  console.error('Restored owner, billing or inbox data could not be verified with the archived keys.')
  process.exitCode = 1
}
