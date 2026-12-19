import { readSettings, toMeta } from '../../packages/workflows/connection-env.ts'
import { readFileSync } from 'node:fs'
import { metaConfig, type MetaConfig } from '../../packages/workflows/meta.ts'
import { start } from './service.ts'
const verifyToken = readFileSync('/meta/verify-token', 'utf8').trim()
if (!/^[a-f0-9]{64}$/.test(verifyToken)) throw Error('Run Meta setup first')
function loadConfig() {
  let config: MetaConfig | null = null
  let invalid = false
  try {
    const saved = readSettings('/settings')
    config = Object.keys(saved).length
      ? toMeta(saved, verifyToken)
      : metaConfig.parse({
          ...JSON.parse(readFileSync('/meta/config.json', 'utf8').replace(/^\uFEFF/, '')),
          verifyToken,
        })
  } catch (e) {
    invalid = (e as NodeJS.ErrnoException).code !== 'ENOENT'
  }
  return { config, invalid }
}
const { config, invalid } = loadConfig()
await start(config, ({ url, options }) => fetch(url, options), invalid, verifyToken, loadConfig)
