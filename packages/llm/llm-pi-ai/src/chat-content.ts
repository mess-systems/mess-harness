import type { Api, Model } from '@earendil-works/pi-ai'

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Apply gateway compatibility after pi-ai has restored reasoning fields from replay signatures.
 * Only the serialized request changes. A shared gateway can route both Mistral and DeepSeek.
 */
export function prepareGatewayPayload(payload: unknown, model: Model<Api>): void {
  if (!record(payload)) return
  delete payload.store
  if (!Array.isArray(payload.messages)) return

  const mistral = /(?:^|\/)mistral/i.test(model.id)
  const deepseek = /(?:^|\/)deepseek(?:[-_.:/]|$)/i.test(model.id)
    || model.provider === 'deepseek' || URL.parse(model.baseUrl)?.hostname === 'api.deepseek.com'
  const requiresHistory = model.compat && 'requiresReasoningContentOnAssistantMessages' in model.compat
    && model.compat.requiresReasoningContentOnAssistantMessages
  if (!mistral && (deepseek || requiresHistory)) return

  for (const message of payload.messages) {
    if (record(message) && message.role === 'assistant') delete message.reasoning_content
  }
}

function thinkingText(value: unknown): string {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map(thinkingText).join('')
  if (!record(value)) return ''
  if (value.type === 'thinking' || value.type === 'reasoning') {
    return thinkingText(value.thinking ?? value.reasoning ?? value.content ?? value.text)
  }
  return typeof value.text === 'string' ? value.text : ''
}

/** pi-ai calls this hook before appending the delta to its text and thinking blocks. */
export function normalizeChatContent(chunk: unknown): void {
  if (!record(chunk) || !Array.isArray(chunk.choices)) return
  for (const choice of chunk.choices) {
    if (!record(choice)) continue
    const delta = choice.delta ?? choice.message
    if (!record(delta)) continue
    if (!choice.delta) choice.delta = delta
    if (!Array.isArray(delta.content)) continue
    let text = ''
    let reasoning = ''
    for (const part of delta.content) {
      if (!record(part)) continue
      if (part.type === 'text' && typeof part.text === 'string') text += part.text
      if (part.type === 'thinking' || part.type === 'reasoning') reasoning += thinkingText(part)
    }
    delta.content = text
    if (reasoning && !delta.reasoning_content && !delta.reasoning && !delta.reasoning_text) {
      delta.reasoning_content = reasoning
    }
  }
}

/** Some gateways answer a stream request with a single JSON completion. Keep SSE streaming unchanged. */
export const fetchChatCompletion: typeof fetch = async (input, init) => {
  const response = await fetch(input, init)
  if (!response.ok || !/^application\/json\b/i.test(response.headers.get('content-type') ?? '')) return response
  const completion: unknown = await response.json()
  const headers = new Headers(response.headers)
  headers.delete('content-length')
  headers.delete('content-encoding')
  headers.set('content-type', 'text/event-stream')
  return new Response('data: ' + JSON.stringify(completion) + '\n\ndata: [DONE]\n\n', {
    status: response.status, statusText: response.statusText, headers,
  })
}
