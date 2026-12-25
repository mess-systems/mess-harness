/** Optional Langfuse trace channel. Never send the session log, headers or hidden reasoning. */
import { createHash, randomBytes } from 'node:crypto'
import { resourceFromAttributes } from '@opentelemetry/resources'
import { ProtobufTraceSerializer } from '@opentelemetry/otlp-transformer'
import type { Attributes, HrTime } from '@opentelemetry/api'
import type { Context } from '@deepseek-ai/cordis'
import type { Session, SessionEvent } from '@deepseek-ai/dsh-session'

type Span = Parameters<typeof ProtobufTraceSerializer.serializeRequest>[0][number]
type Source = Pick<Session, 'id' | 'header' | 'requestContext'>
interface Call { name: string; start: number; input: string; skill?: string }
interface Branch {
  root: string
  id: string
  turn: string
  start: number
  step: number
  input: string
  calls: Map<string, Call>
}

const resource = resourceFromAttributes({ 'service.name': 'mess-harness' })
const spanId = (): string => randomBytes(8).toString('hex')
const clock = (ms: number): HrTime => [Math.floor(ms / 1000), (ms % 1000) * 1_000_000]
const traceId = (id: string): string => createHash('sha256').update(id).digest('hex').slice(0, 32)

// Drop the entire preview on credential markers, including incomplete JSON and PEM blocks.
function preview(text: string): string {
  const part = text.slice(0, 2048)
  if (/authorization|bearer\s|basic\s|cookie|password|passphrase|secret|token|api[-_ ]?key|private key|sk-[\w-]+|https?:\/\/[^/\s]+@/iu.test(part)) return '[redacted]'
  return part.length < text.length ? part + '…' : part
}

function visibleText(blocks: readonly { type: string }[]): string {
  let text = ''
  for (const block of blocks) {
    if (block.type === 'text' && 'text' in block && typeof block.text === 'string') text += block.text.slice(0, 2049)
    if (text.length > 2048) break
  }
  return preview(text)
}

/** A bounded, single-flight queue. Only disposal waits for network I/O. */
export function langfuseChannel(env: NodeJS.ProcessEnv, send = globalThis.fetch) {
  const { LANGFUSE_BASE_URL: base, LANGFUSE_PUBLIC_KEY: pub, LANGFUSE_SECRET_KEY: secret } = env
  if (env.MESS_HARNESS_TRACING !== '1' || env.DSH_TELEMETRY_DISABLED || !base || !pub || !secret) return
  const url = URL.parse(base)
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return
  url.pathname = url.pathname.replace(/\/+$/u, '') + '/api/public/otel/v1/traces'
  const endpoint = url.href
  const authorization = 'Basic ' + Buffer.from(pub + ':' + secret).toString('base64')
  const user = env.MESS_HARNESS_USER_ID || env.LANGFUSE_USER_ID
  const credentials = [pub, secret]
  const active = new Map<string, Branch>()
  const queue: Span[] = []
  let pending: Promise<void> | undefined
  let closed = false

  async function drain(): Promise<void> {
    while (queue.length) {
      const batch = queue.splice(0, 64)
      try {
        const bytes = ProtobufTraceSerializer.serializeRequest(batch)
        if (!bytes) continue
        const response = await send(endpoint, {
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(3000),
          headers: { authorization, 'content-type': 'application/x-protobuf' }, body: Buffer.from(bytes),
        })
        await response.body?.cancel()
      } catch (_error) {
        // Drop this batch. Transport exceptions can include credentials and payloads.
      }
    }
  }

  function schedule(): void {
    pending ??= Promise.resolve().then(drain).finally(() => {
      pending = undefined
      if (queue.length) schedule()
    })
  }

  function enqueue(span: Span): void {
    if (closed || queue.length >= 512) return
    queue.push(span)
    schedule()
  }

  function observe(session: Source, event: SessionEvent): void {
    const { time } = event
    const parent = session.header.origin === 'subagent' ? session.header.parentSession : undefined
    const ancestor = parent ? active.get(parent) : undefined
    const first = !active.has(session.id)
    let branch = active.get(session.id)
    if (!branch) {
      if (event.type !== 'turn/start' && event.type !== 'step/start') return
      branch = { root: ancestor?.root ?? parent ?? session.id, id: spanId(), turn: spanId(), start: time, step: time, input: '', calls: new Map() }
      active.set(session.id, branch)
    }
    const state = branch
    const trace = traceId(state.root)
    function emit(name: string, type: string, start: number, attributes: Attributes, failed = false,
      id = spanId(), parentId: string | undefined = state.turn): void {
      for (const [key, value] of Object.entries(attributes)) {
        if (typeof value === 'string' && credentials.some(key => value.includes(key))) attributes[key] = '[redacted]'
      }
      const context = { traceId: trace, spanId: id, traceFlags: 1 }
      enqueue({
        name, kind: type === 'generation' ? 2 : 0, spanContext: () => context,
        ...parentId ? { parentSpanContext: { ...context, spanId: parentId } } : {},
        resource, instrumentationScope: { name: 'mess-harness' }, startTime: clock(start),
        endTime: clock(Math.max(start, time)), duration: clock(Math.max(0, time - start)), ended: true,
        attributes: {
          'langfuse.session.id': state.root, 'session.id': state.root, 'mess.session.id': session.id,
          ...user ? { 'langfuse.user.id': user, 'user.id': user } : {},
          'langfuse.observation.type': type, ...failed ? { 'langfuse.observation.level': 'ERROR' } : {},
          ...Object.fromEntries(Object.entries(attributes).filter(([, value]) => value !== undefined)),
        },
        status: { code: failed ? 2 : 1 }, links: [], events: [],
        droppedAttributesCount: 0, droppedEventsCount: 0, droppedLinksCount: 0,
      })
    }

    if (first) {
      emit(parent ? 'Subagent' : 'Mess Harness', 'agent', time,
        parent ? { 'mess.parent.session.id': parent } : {}, false, state.id, ancestor?.turn ?? '')
    }
    switch (event.type) {
      case 'turn/start':
        state.input = ''
        state.start = state.step = time
        state.turn = spanId()
        state.calls.clear()
        break
      case 'step/start':
        state.step = time
        break
      case 'user/message': {
        const source: { kind: string } = event.data.source
        if (source.kind === 'user') state.input = visibleText(event.data.content)
        if (source.kind === 'skill-invocation' && 'name' in source && typeof source.name === 'string') {
          emit('Load skill', 'tool', time, { 'gen_ai.tool.name': 'skill', 'skill.name': source.name })
        }
        break
      }
      case 'assistant/message':
      case 'assistant/attempt': {
        const route = session.requestContext()
        const data = event.type === 'assistant/message' ? event.data : undefined
        const usage = data?.usage
        const model = data?.message.source.model ?? route?.model
        const input = usage && usage.inputTokens + (usage.cacheReadTokens ?? 0) + (usage.cacheWriteTokens ?? 0)
        emit('Chat completion', 'generation', state.step, {
          'gen_ai.operation.name': 'chat', 'gen_ai.request.model': model, 'langfuse.observation.model.name': model,
          'gen_ai.provider.name': route?.provider, 'gen_ai.usage.input_tokens': input,
          'gen_ai.usage.output_tokens': usage?.outputTokens, 'gen_ai.usage.cache_read.input_tokens': usage?.cacheReadTokens,
          'gen_ai.usage.cache_creation.input_tokens': usage?.cacheWriteTokens,
          ...usage ? { 'langfuse.observation.usage_details': JSON.stringify({
            input, output: usage.outputTokens, cache_read_input_tokens: usage.cacheReadTokens,
            cache_creation_input_tokens: usage.cacheWriteTokens, reasoning_tokens: usage.reasoningTokens,
          }) } : {},
          ...state.input ? { 'langfuse.observation.input': state.input } : {},
          ...data ? { 'langfuse.observation.output': visibleText(data.message.content) } : {},
        }, !data || data.interrupted === true)
        state.step = time
        break
      }
      case 'tool/call': {
        const data = event.data
        const call: Call = { name: data.name, start: time, input: preview(data.arguments) }
        if (data.name === 'skill' && data.arguments.length <= 4096) {
          try {
            const args: unknown = JSON.parse(data.arguments)
            if (args && typeof args === 'object' && 'name' in args && typeof args.name === 'string') call.skill = preview(args.name)
          } catch (_error) { /* Incomplete model arguments still have a call and result. */ }
        }
        state.calls.set(data.callId, call)
        break
      }
      case 'tool/result': {
        const { message, error } = event.data
        const call = state.calls.get(message.source.callId)
        if (!call) return
        state.calls.delete(message.source.callId)
        state.input = visibleText(message.content)
        emit(call.name, 'tool', call.start, {
          'gen_ai.tool.name': call.name, 'langfuse.observation.input': call.input,
          'langfuse.observation.output': state.input, 'skill.name': call.skill, 'error.type': error?.code,
        }, message.isError === true)
        break
      }
      case 'turn/end': {
        const { turn, reason } = event.data
        for (const call of state.calls.values()) emit(call.name, 'tool', call.start, { 'error.type': 'interrupted' }, true)
        state.calls.clear()
        emit('Turn ' + String(turn), 'span', state.start, {
          'mess.turn.outcome': reason.kind, ...reason.kind === 'error' ? { 'error.type': reason.error.code } : {},
        }, reason.kind === 'error', state.turn, state.id)
        break
      }
    }
  }

  return {
    event(session: Source, event: SessionEvent) {
      try { observe(session, event) } catch (_error) { /* A trace must never disrupt a session. */ }
    },
    dispose(session: Source) { active.delete(session.id) },
    async close() {
      closed = true
      active.clear()
      if (pending) await Promise.race([pending, new Promise<void>(resolve => setTimeout(resolve, 1000).unref())])
      queue.length = 0
    },
  }
}

/** Subscribe only when all explicit export settings are present. */
export function installLangfuse(ctx: Context): void {
  const channel = langfuseChannel(process.env)
  if (!channel) return
  ctx.on('session/event', channel.event)
  ctx.on('session/disposed', channel.dispose)
  ctx.effect(() => channel.close)
}
