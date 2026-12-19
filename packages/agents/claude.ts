import { createSdkMcpServer, query, tool } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { scopeSchema, type Span } from '../contracts/review.ts'
import { bands, catalogue } from '../../catalogues/services.ts'
import { prompt } from '../../prompts/lead-v1.ts'
export type Meter = { input: number; output: number; read: number; write: number; usd: number }
export const names = ['get_enquiry', 'get_service_bands', 'get_thread_context'].map(
  (t) => 'mcp__desk__' + t,
)
export function readTools(spans: Span[]) {
  let calls = 0
  const read = (data: unknown) => {
    if (++calls > 6) throw Error('tool_limit')
    return { content: [{ type: 'text' as const, text: JSON.stringify(data) }] }
  }
  return createSdkMcpServer({
    name: 'desk',
    tools: [
      tool('get_enquiry', 'Read the current redacted evidence spans', {}, async () => read(spans)),
      tool(
        'get_service_bands',
        'Read current AI automation bands',
        { service: z.literal('AI automation') },
        async () => read({ catalogue, bands }),
      ),
      tool(
        'get_thread_context',
        'Prior messages for this case, empty for new enquiries',
        { limit: z.number().int().min(1).max(3) },
        async () => read([]),
      ),
    ],
  })
}
type Config = { key: string; model: string; cap: number; simulatorPort?: number }
export async function extract(spans: Span[], config: Config, record: (meter: Meter) => void) {
  const dir = await mkdtemp(join(tmpdir(), 'scope-'))
  const abortController = new AbortController()
  const timer = setTimeout(() => abortController.abort(), 90000)
  try {
    const stream = query({
      prompt: 'Qualify the current enquiry using the desk tools. Return the structured result.',
      options: {
        cwd: dir,
        env: {
          HOME: dir,
          PATH: '/usr/local/bin:/usr/bin:/bin',
          CLAUDE_CONFIG_DIR: dir,
          ANTHROPIC_API_KEY: config.key,
          CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
          DISABLE_AUTOUPDATER: '1',
          ENABLE_TOOL_SEARCH: 'false',
          ...(config.simulatorPort
            ? { ANTHROPIC_BASE_URL: 'http://127.0.0.1:' + config.simulatorPort }
            : {}),
        },
        systemPrompt: prompt,
        model: config.model,
        tools: [],
        allowedTools: names,
        permissionMode: 'dontAsk',
        settingSources: [],
        strictMcpConfig: true,
        mcpServers: { desk: readTools(spans) },
        persistSession: false,
        abortController,
        maxTurns: 5,
        maxBudgetUsd: config.cap,
        outputFormat: {
          type: 'json_schema',
          schema: z.toJSONSchema(scopeSchema, { target: 'draft-7' }),
        },
      },
    })
    for await (const message of stream) {
      if (message.type === 'system' && message.subtype === 'init') {
        if (config.simulatorPort) console.log('SDK tools', message.tools)
        if (
          message.tools.some((t) => ![...names, 'StructuredOutput'].includes(t)) ||
          !message.tools.includes(names[0]!)
        )
          throw Error('tool_policy')
      }
      if (message.type === 'result') {
        const u = message.usage
        record({
          input: u.input_tokens,
          output: u.output_tokens,
          read: u.cache_read_input_tokens ?? 0,
          write: u.cache_creation_input_tokens ?? 0,
          usd: message.total_cost_usd,
        })
        if (message.subtype !== 'success' || message.is_error || !message.structured_output)
          throw Error('model_result')
        return message.structured_output
      }
    }
    throw Error('incomplete_result')
  } finally {
    clearTimeout(timer)
    await rm(dir, { recursive: true, force: true })
  }
}
