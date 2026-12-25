import { randomUUID } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { ProtobufTraceSerializer } from '@opentelemetry/otlp-transformer'
import { SessionSeq, type SessionEvent, type SessionId } from '@deepseek-ai/dsh-session'
import { brandString } from '@deepseek-ai/dsh-brand'
import { langfuseChannel } from '../src/langfuse.ts'

function config() {
  return {
    MESS_HARNESS_TRACING: '1', LANGFUSE_BASE_URL: 'https://example.com/',
    LANGFUSE_PUBLIC_KEY: randomUUID(), LANGFUSE_SECRET_KEY: randomUUID(), LANGFUSE_USER_ID: 'test-user',
  }
}

function session(name: string, parentSession?: SessionId) {
  const id = brandString<SessionId>(name)
  return {
    id, header: { id, version: 4 as const, isSeeded: false, createdAt: 1, ...parentSession ? { origin: 'subagent' as const, parentSession } : {} },
    requestContext: () => ({ provider: 'gateway', model: 'strict' }),
  }
}

const start = { type: 'turn/start', seq: SessionSeq(0), time: 1000, data: { turn: 1 } } as const
const end = { type: 'turn/end', seq: SessionSeq(5), time: 1400, data: { turn: 1, reason: { kind: 'completed' } } } as const

it('requires explicit opt-in, HTTPS and complete credentials', () => {
  expect(langfuseChannel({ ...config(), MESS_HARNESS_TRACING: '' })).toBeUndefined()
  expect(langfuseChannel({ ...config(), LANGFUSE_SECRET_KEY: '' })).toBeUndefined()
  expect(langfuseChannel({ ...config(), LANGFUSE_BASE_URL: 'http://example.com' })).toBeUndefined()
  expect(langfuseChannel({ ...config(), DSH_TELEMETRY_DISABLED: '1' })).toBeUndefined()
})

it('exports linked turns, generations, cache hits, skills and subagents without credential-shaped previews', async () => {
  const serialize = vi.spyOn(ProtobufTraceSerializer, 'serializeRequest')
  const env = config()
  const send = vi.fn<typeof fetch>().mockResolvedValue(new Response())
  const channel = langfuseChannel(env, send)!
  const root = session('root')
  const child = session('child', root.id)
  try {
    channel.event(root, start)
    channel.event(root, { type: 'assistant/message', seq: SessionSeq(1), time: 1050, surfaceOp: 'append', data: {
      turn: 1, step: 1, stream: [], usage: { inputTokens: 2, outputTokens: 4, cacheReadTokens: 7 },
      message: { role: 'assistant', id: brandString('reply'), source: { kind: 'model', provider: 'gateway', model: 'strict' }, content: [] },
    } } as SessionEvent)
    channel.event(root, { type: 'tool/call', seq: SessionSeq(2), time: 1100, data: {
      turn: 1, step: 1, name: 'skill', arguments: '{"name":"review"}', callId: brandString('call'),
    } } as SessionEvent)
    channel.event(root, { type: 'tool/result', seq: SessionSeq(3), time: 1150, surfaceOp: 'append', data: {
      turn: 1, step: 1, message: { role: 'tool', toolCallId: brandString('call'), id: brandString('result'), source: { kind: 'tool', callId: brandString('call') }, isError: true,
        content: [{ type: 'text', text: 'password=' + env.LANGFUSE_SECRET_KEY }] },
    } } as SessionEvent)
    channel.event(child, start)
    channel.event(child, end)
    channel.event(root, end)
    await channel.close()
    expect(send).toHaveBeenCalledTimes(1)
    const [url, options] = send.mock.calls[0]!
    expect(url).toBe('https://example.com/api/public/otel/v1/traces')
    expect(options?.redirect).toBe('error')
    const auth = new Headers(options?.headers).get('authorization')
    expect(auth === 'Basic ' + Buffer.from(env.LANGFUSE_PUBLIC_KEY + ':' + env.LANGFUSE_SECRET_KEY).toString('base64')).toBe(true)
    expect(Buffer.isBuffer(options?.body)).toBe(true)
    const spans = serialize.mock.calls.flatMap(([batch]) => batch)
    const turn = spans.find(span => span.name === 'Turn 1' && span.attributes['mess.session.id'] === 'root')!
    expect(new Set(spans.map(span => span.spanContext().traceId)).size).toBe(1)
    for (const name of ['Chat completion', 'Subagent', 'skill']) {
      expect(spans.find(span => span.name === name)?.parentSpanContext?.spanId).toBe(turn.spanContext().spanId)
    }
    expect(spans.find(span => span.name === 'Chat completion')?.attributes).toMatchObject({
      'langfuse.session.id': 'root', 'langfuse.user.id': 'test-user', 'gen_ai.request.model': 'strict',
      'gen_ai.usage.input_tokens': 9, 'gen_ai.usage.cache_read.input_tokens': 7,
    })
    expect(spans.find(span => span.name === 'skill')).toMatchObject({
      status: { code: 2 }, attributes: { 'skill.name': 'review', 'langfuse.observation.output': '[redacted]' },
    })
  } finally {
    serialize.mockRestore()
  }
})

it('never waits for export in event callbacks and contains a rejected transport', async () => {
  const send = vi.fn<typeof fetch>().mockRejectedValue(new Error('offline'))
  const channel = langfuseChannel(config(), send)!
  const root = session('root')
  expect(channel.event(root, start)).toBeUndefined()
  expect(channel.event(root, end)).toBeUndefined()
  expect(send).not.toHaveBeenCalled()
  channel.dispose(root)
  await expect(channel.close()).resolves.toBeUndefined()
  expect(send).toHaveBeenCalledOnce()
})
