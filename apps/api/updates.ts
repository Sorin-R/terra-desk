import { readFile, writeFile, link, unlink } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import manifest from '../../package.json' with { type: 'json' }

const tag = z.string().regex(/^v(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/)
const commit = z.string().regex(/^[a-f0-9]{40}$/)
const snapshot = z.strictObject({
  checked: z.number().int().nonnegative(),
  tag: tag.nullable(),
  commit: commit.nullable(),
  phase: z.enum([
    'idle',
    'checking',
    'installing',
    'failed',
    'blocked',
    'restored',
    'installed',
    'error',
  ]),
  version: tag,
  notes: z.string().max(1600),
  request: z.string().max(48),
})
const action = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('check') }),
  z.strictObject({ op: z.literal('install'), tag, commit }),
])
export function updateRoutes(app: FastifyInstance, enabled: boolean, dir = '/run/desk-updates') {
  const path = '/v1/agent/updates'
  const current = 'v' + manifest.version
  async function status() {
    if (!enabled) return null
    try {
      return snapshot.parse(JSON.parse(await readFile(dir + '/state.json', 'utf8')))
    } catch {
      return null
    }
  }
  app.get(path, async () => ({ state: await status() }))
  app.post(
    path,
    { config: { rateLimit: { max: 8, timeWindow: '1 minute' } } },
    async (req, res) => {
      const s = await status(),
        input = action.safeParse(req.body)
      if (!s) return res.code(503).send({ error: 'Installer unavailable' })
      if (!input.success) return res.code(400).send({ error: 'Invalid request' })
      const a = input.data
      if (
        s.phase === 'installing' ||
        s.phase === 'checking' ||
        (a.op === 'install' &&
          (s.version !== current ||
            s.tag !== a.tag ||
            s.commit !== a.commit ||
            !newer(a.tag, current) ||
            Date.now() - s.checked > 8 * 86400000 ||
            s.checked > Date.now() + 60000 ||
            s.phase !== 'idle'))
      )
        return res.code(409).send({ error: 'Check again before proceeding' })
      const id = randomUUID(),
        tmp = dir + '/queue/' + id
      try {
        await writeFile(tmp, JSON.stringify({ ...a, id, issued: Date.now() }), {
          flag: 'wx',
          mode: 0o600,
        })
        await link(tmp, dir + '/queue/request')
        return res.code(202).send({ id })
      } catch {
        return res
          .code(409)
          .send({ error: 'Another request is pending or the installer is unavailable' })
      } finally {
        await unlink(tmp).catch(() => {})
      }
    },
  )
}
function newer(a: string, b: string) {
  const left = a.slice(1).split('.').map(Number),
    right = b.slice(1).split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    if (left[i] !== right[i]) return left[i]! > right[i]!
  }
  return false
}
