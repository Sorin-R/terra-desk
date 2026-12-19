// Exercise the bundled Claude runtime against a local, scripted Messages endpoint.
import { createServer } from 'node:http'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { extract, names, type Meter } from '../packages/agents/claude.ts'
import { evidence, localScope, validateScope } from '../packages/workflows/qualification.ts'
const spans = evidence({
  name: 'Sam Lee',
  email: 'sam@example.test',
  subject: 'Mobile app',
  details: 'An Android booking app',
  flags: [],
})
const scope = localScope(spans)
let read = false,
  completed = false,
  meter: Meter | undefined
const server = createServer(async (req, res) => {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk)
  if (req.url?.includes('count_tokens')) {
    res.setHeader('content-type', 'application/json')
    res.end('{"input_tokens":12}')
    return
  }
  if (!req.url?.startsWith('/v1/messages')) {
    res.writeHead(404)
    res.end()
    return
  }
  const body = JSON.parse(Buffer.concat(chunks).toString())
  const tools = body.tools?.map((t: { name: string }) => t.name) ?? []
  const isRead = JSON.stringify(body.messages).includes('Android booking app')
  if (!tools.includes('StructuredOutput')) {
    res.writeHead(400)
    res.end('{}')
    return
  }
  if (isRead) completed = true
  else read = true
  const input = isRead ? scope : {}
  const block = {
    type: 'tool_use',
    id: isRead ? 'toolu_02' : 'toolu_01',
    name: isRead ? 'StructuredOutput' : names[0],
    input,
  }
  const msg = {
    id: 'msg_' + block.id,
    type: 'message',
    role: 'assistant',
    model: body.model,
    content: [block],
    stop_reason: 'tool_use',
    stop_sequence: null,
    usage: {
      input_tokens: 50,
      output_tokens: 42,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
    },
  }
  if (!body.stream) {
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify(msg))
    return
  }
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  function send(type: string, data: object) {
    res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...data }) + '\n\n')
  }
  send('message_start', { message: { ...msg, content: [], stop_reason: null } })
  send('content_block_start', { index: 0, content_block: { ...block, input: {} } })
  send('content_block_delta', {
    index: 0,
    delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) },
  })
  send('content_block_stop', { index: 0 })
  send('message_delta', {
    delta: { stop_reason: 'tool_use', stop_sequence: null },
    usage: msg.usage,
  })
  send('message_stop', {})
  res.end()
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const addr = server.address()
assert(addr && typeof addr === 'object')
try {
  const output = await extract(
    spans,
    { model: 'claude-sonnet-4-6', key: 'local-test-only', cap: 1, simulatorPort: addr.port },
    (m) => (meter = m),
  )
  assert.deepEqual(validateScope(output, spans).scope, scope)
  assert(read && completed && meter && meter.input > 0)
  console.log(
    'PASS Claude SDK + scoped MCP read + structured output + usage, simulated Messages API',
  )
} finally {
  server.closeAllConnections()
  server.close()
}
