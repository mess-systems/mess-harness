/** Filter incidental credential disclosures before a tool result enters Session history. @module */
import type { PostToolDecision, ToolExecutionResult, ToolExecutionSuccess } from '@deepseek-ai/dsh-tools'

type Value = ToolExecutionSuccess['value']

function contains(value: unknown, literal: string): boolean {
  if (typeof value === 'string') return value.includes(literal)
  if (value === null || typeof value !== 'object') return false
  if (Array.isArray(value)) return value.some(item => contains(item, literal))
  return Object.entries(value).some(([key, item]) => key.includes(literal) || contains(item, literal))
}

function replace(value: Value, literal: string, alias: string): Value {
  if (typeof value === 'string') return value.replaceAll(literal, () => alias)
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(item => replace(item, literal, alias))
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replace(item, literal, alias)]))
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
  const original = decision.kind === 'accept' && decision.value !== undefined ? decision.value : result.value
  let value = original
  let changed = false
  for (const [literal, alias] of Array.from(secrets).sort(([a], [b]) => b.length - a.length)) {
    if (!contains(result, literal) && !contains(decision, literal)) continue
    if (value !== undefined && decision.kind === 'accept' && decision.content === undefined
      && contains(original, literal) && !contains(result.meta, literal) && !contains(result.additionalContexts, literal)
      && !contains(decision.additionalContexts, literal)) {
      if (contains(value, literal)) {
        value = replace(value, literal, alias)
        changed = true
      }
      if (changed && !contains(value, literal)) continue
    }
    return {
      kind: 'block',
      feedback: [{ type: 'text', text: `Output withheld because it contained ${alias}. Check the action before retrying.` }],
      info: { name: 'SecretError', code: 'SECRET_OUTPUT_WITHHELD' },
    }
  }
  if (changed && value !== undefined) {
    return { kind: 'accept', value, ...decision.additionalContexts ? { additionalContexts: decision.additionalContexts } : {} }
  }
  return decision
}
