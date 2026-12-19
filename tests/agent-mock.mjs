import { writeSettings } from '../packages/workflows/connection-env.ts'
if (
  !process.env.PILOT_TEST_PROJECT?.startsWith('terra-test-agent-') ||
  process.env.DESK_PORT !== '14312'
)
  throw Error('Disposable test only')
writeSettings('/connections/openai', { OPENAI_API_KEY: 'synthetic-fixture' })
globalThis.fetch = async (url, request) => {
  const body = JSON.parse(request.body)
  const text = JSON.parse(body.input).incoming
  if (
    url !== 'https://api.openai.com/v1/responses' ||
    body.store !== false ||
    !body.text.format.strict ||
    request.headers.Authorization !==
      (body.instructions.includes('Blue Studio')
        ? 'Bearer synthetic-studio'
        : 'Bearer synthetic-fixture') ||
    text.includes('@') ||
    text.includes('07890') ||
    text.includes('example.org')
  )
    throw Error('Invalid request')
  const pitch = text.includes('We offer')
  if (text.includes('FAIL')) return new Response('Unavailable', { status: 503 })
  const draft = body.text.format.name === 'sales_draft'
  if (
    draft &&
    (/PRIVATE_NOTE|private@|example.org|07890|other customer/i.test(body.input) ||
      !body.instructions.includes('Include booking advice'))
  )
    throw Error('Unexpected sales context')
  const answer = draft
    ? {
        opening: 'Thank you for your website enquiry.',
        scope: 'We can discuss a booking website for your six-week target.',
        next: 'Which booking system do you use?',
      }
    : {
        category: pitch ? 'promotion' : 'lead',
        product: pitch ? '' : 'web',
        confidence: 'high',
        reason: 'Test assessment',
        evidence: pitch ? 'We offer' : 'Please quote',
        next: 'Review',
        advice: body.instructions.includes('Include booking advice')
          ? 'Custom skill applied'
          : 'Default',
        requirements: 'booking website',
        timeline: 'six weeks',
        budget: '',
        meeting: '',
      }
  return Response.json({
    status: 'completed',
    output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(answer) }] }],
    usage: { total_tokens: 120, input_tokens: 70, output_tokens: 50 },
  })
}
