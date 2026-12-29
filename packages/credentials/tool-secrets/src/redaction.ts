/** Filter incidental credential disclosures before a tool result enters Session history. @module */
import type { PostToolDecision, ToolExecutionResult, ToolExecutionSuccess } from '@deepseek-ai/dsh-tools'

type Value = ToolExecutionSuccess['value']
const fragmentLength = 12
const longSecretLength = 16

/** Shared refusal for the command and the post-execution filter. */
export const withheldMessage = 'Output withheld because it may contain a credential. Check the action before retrying.'

function forms(value: string): Set<string> {
  const bytes = Buffer.from(value)
  const base64 = bytes.toString('base64')
  const hex = bytes.toString('hex')
  const component = encodeURIComponent(value.toWellFormed())
  const wrapped = base64.replace(/.{76}(?=.)/g, '$&\n')
  const variants = new Set([
    value, [...value].reverse().join(''), hex, hex.toUpperCase(),
    base64, base64.replace(/=+$/, ''), wrapped, wrapped.replaceAll('\n', '\r\n'),
    bytes.toString('base64url'), base64.replaceAll('+', '-').replaceAll('/', '_'),
  ])
  for (const encoded of [
    component,
    component.replace(/[!'()*]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`),
    new URLSearchParams({ v: value }).toString().slice(2),
    hex.toUpperCase().replace(/../g, '%$&'),
  ]) {
    variants.add(encoded)
    variants.add(encoded.replace(/%[\dA-F]{2}/g, escape => escape.toLowerCase()))
  }
  return variants
}

/**
 * Build a filter local to one execution or result. Match complete forms first so
 * an ordinary echo becomes a name. A remaining long fragment blocks the output.
 * @param secrets - nonempty credential values and their public names.
 * @returns a text filter that returns undefined for a fragment.
 */
export function createRedactor(secrets: ReadonlyMap<string, string>): (text: string) => string | undefined {
  const replacements = new Map<string, string>()
  const fragments = new Set<string>()
  for (const [value, alias] of secrets) {
    for (const form of forms(value)) replacements.set(form, alias)
    if (value.length < longSecretLength) continue
    for (let offset = 0; offset <= value.length - fragmentLength; offset++) {
      fragments.add(value.slice(offset, offset + fragmentLength))
    }
  }
  const ordered = [...replacements].sort(([a], [b]) => b.length - a.length)
  return (text) => {
    for (const [form, alias] of ordered) {
      if (text.includes(form)) text = text.replaceAll(form, () => alias)
    }
    if (fragments.size > 0) {
      for (let offset = 0; offset <= text.length - fragmentLength; offset++) {
        if (fragments.has(text.slice(offset, offset + fragmentLength))) return undefined
      }
    }
    return text
  }
}

function anyText(value: unknown, matches: (text: string) => boolean): boolean {
  if (typeof value === 'string') return matches(value)
  if (value === null || typeof value !== 'object') return false
  if (Array.isArray(value)) return value.some(item => anyText(item, matches))
  return Object.entries(value).some(([key, item]) => matches(key) || anyText(item, matches))
}

function replace(value: Value, redact: (text: string) => string | undefined): Value {
  if (typeof value === 'string') return redact(value) ?? value
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(item => replace(item, redact))
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replace(item, redact)]))
}

/**
 * The registry validates and renders replacement values again. Withhold results
 * when a separate projection or a field name could still disclose a credential.
 * @param result - original outcome of a tool call.
 * @param decision - downstream policy including any substituted content.
 * @param secrets - current nonempty values and their public aliases.
 * @returns the original policy, a redacted value or a refusal without the original payload.
 */
export function redactResult(
  result: Readonly<ToolExecutionResult>, decision: PostToolDecision, secrets: ReadonlyMap<string, string>,
): PostToolDecision {
  if (secrets.size === 0) return decision
  const redact = createRedactor(secrets)
  const exposed = (text: string) => redact(text) !== text
  const withheld: PostToolDecision = {
    kind: 'block',
    feedback: [{ type: 'text', text: withheldMessage }],
    info: { name: 'SecretError', code: 'SECRET_OUTPUT_WITHHELD' },
  }
  if (result.isError || decision.kind === 'block' || decision.content !== undefined) {
    return anyText(result, exposed) || anyText(decision, exposed) ? withheld : decision
  }
  if (anyText([result.meta, result.additionalContexts, decision.additionalContexts], exposed)) return withheld
  const original = decision.value !== undefined ? decision.value : result.value
  if (!anyText(original, exposed)) return anyText(result.content, exposed) ? withheld : decision
  const value = replace(original, redact)
  // Field names and partial matches cannot be rewritten. A rendered fragment
  // can also occur independently of the structured value.
  if (anyText(value, exposed) || anyText(result.content, text => redact(text) === undefined)) return withheld
  return { kind: 'accept', value, ...decision.additionalContexts ? { additionalContexts: decision.additionalContexts } : {} }
}
