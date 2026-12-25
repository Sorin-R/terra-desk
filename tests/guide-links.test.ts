import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

it('keeps user guide dashboard links on the documented local trial port', () => {
  for (const name of ['ACCOUNTS', 'META_SETUP', 'SALES', 'WHATSAPP_SETUP']) {
    const guide = readFileSync('docs/' + name + '.md', 'utf8')
    expect(guide).not.toContain('127.0.0.1:4310')
    expect(guide).toContain('http://127.0.0.1:14320/')
  }
})
