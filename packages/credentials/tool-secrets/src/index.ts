/** Model tools for one approved, foreground use of a named credential. @module */
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { credentialRef, type CredentialRef, isCredentialKeySegment, isCredentialRefName } from '@deepseek-ai/dsh-credentials'
import { HarnessError } from '@deepseek-ai/dsh-error'
import type {} from '@deepseek-ai/dsh-sandbox-policy'
import type { CollectedOutput, ShellRunResult } from '@deepseek-ai/dsh-shell'
import { defineTool, TOOL_ABORTED, ToolArgsError, ToolContextUnavailableError } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-user-approval'
import type {} from '@deepseek-ai/dsh-working-directory'
import { createRedactor, redactResult, withheldMessage } from './redaction.ts'

/** Loader identity. */
export const name = 'tool-secrets'

/** Only a local shell with a credential provider can offer these tools. */
export const inject = ['credentials', 'shell', 'tools', 'workingDirectory']

/** Operator-controlled access to credential references. */
export interface Config {
  /** Public alias to credential reference. Omission exposes no names. */
  references: Record<string, string>
}

/** No credential is discoverable by default. */
export const Config: z<Config> = z.object({
  references: z.dict(z.string()).default({}),
})

type SecretErrorCode = 'SECRET_CONFIG_INVALID' | 'SECRET_UNAVAILABLE' | 'SECRET_APPROVAL_REQUIRED'
  | 'SECRET_PROVIDER_FAILED' | 'SECRET_COMMAND_FAILED' | 'SECRET_OUTPUT_WITHHELD'

class SecretError extends HarnessError {
  constructor(message: string, code: SecretErrorCode, options?: ErrorOptions) {
    super(message, code, options)
    this.name = 'SecretError'
  }
}

function unavailable(): SecretError {
  return new SecretError('Secret unavailable. Use list_secrets to choose a configured name.', 'SECRET_UNAVAILABLE')
}

function providerFailure(cause: unknown): SecretError {
  return new SecretError('Credential lookup failed. Ask the user to check the credential provider.', 'SECRET_PROVIDER_FAILED', { cause })
}

/** A retained tail can begin halfway through a secret. Discard that stream in full. */
function renderStream(stream: CollectedOutput, redact: ReturnType<typeof createRedactor>): string {
  if (stream.truncated) return '[output omitted: capture limit exceeded]'
  const text = redact(stream.text)
  if (text === undefined) {
    throw new SecretError(withheldMessage, 'SECRET_OUTPUT_WITHHELD')
  }
  return text
}

function renderResult(result: ShellRunResult, value: string, alias: string): string {
  if (result.aborted) {
    const error = new HarnessError('Tool call aborted.', TOOL_ABORTED)
    error.name = 'AbortError'
    throw error
  }
  const redact = createRedactor(new Map([[value, alias]]))
  const lines = [renderStream(result.stdout, redact)]
  const stderr = renderStream(result.stderr, redact)
  if (stderr) lines.push('[stderr]', stderr)
  if (result.sandbox?.denied) lines.push('[sandbox: file access denied]')
  if (result.timedOut) lines.push('[timed out]')
  if (result.signal !== null) lines.push(`[killed by signal: ${result.signal}]`)
  if (result.exitCode !== null) lines.push(`[exit code: ${result.exitCode}]`)
  return lines.join('\n')
}

/**
 * Register name discovery and approved per-command injection. Both registrations
 * expire with the plugin. Values stay local to one execution.
 * @param ctx - scoped host services.
 * @param config - the complete allowlist for this instance.
 */
export function apply(ctx: Context, config: Config): void {
  const references = new Map<string, CredentialRef>(Object.entries(config.references).map(([alias, ref]) => {
    if (!isCredentialKeySegment(alias) || !isCredentialRefName(ref)) {
      throw new SecretError('Map lowercase, hyphenated secret names to credential reference names.', 'SECRET_CONFIG_INVALID')
    }
    return [`secret://${alias}`, credentialRef(ref)] as const
  }))

  const list = defineTool({
    name: 'list_secrets',
    description: 'List available secret:// names for run_with_secret. Values are never returned.',
    parameters: {},
    output: {
      schema: { type: 'array', items: { type: 'string' } },
      render: (_args, names) => [{ type: 'text', text: JSON.stringify(names) }],
    },
    async execute() {
      const names: string[] = []
      try {
        for (const [alias, ref] of references) {
          if ((await ctx.credentials.describe(ref)).configured) names.push(alias)
        }
      } catch (cause) {
        throw providerFailure(cause)
      }
      return names.sort()
    },
    presentCall: () => ({ card: 'generic', kind: 'read', title: 'List secret names' }),
  })

  const run = defineTool({
    name: 'run_with_secret',
    description: 'Request approval to run one foreground shell command with MESS_SECRET in its environment. '
      + 'Use a program that reads the environment directly. Never print, encode, save or pass the value as an argument.',
    parameters: {
      secret: { type: 'string', required: true, description: 'Exact secret:// name from list_secrets.' },
      command: { type: 'string', required: true, description: 'Command in the session working directory.' },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, text) => [{ type: 'text', text }],
    },
    presentCall: args => ({ card: 'terminal', title: args.command, description: args.secret }),
    async execute({ command, secret }, exec) {
      const ref = references.get(secret)
      if (ref === undefined) throw unavailable()
      if (!command.trim() || command.includes('\0')) throw new ToolArgsError(['Provide a non-empty shell command without NUL.'])
      if (!exec.agent) throw new ToolContextUnavailableError('Secret use requires an agent session.')
      const workdir = await ctx.workingDirectory.ensure(exec.agent, exec.signal)
      const approval = await ctx.get('approval')?.request({
        agent: exec.agent, toolName: exec.name, callId: exec.callId, signal: exec.signal,
        reason: `Give ${secret} to this command as MESS_SECRET in ${workdir}?\n${command}`,
      })
      if (approval !== 'allowed-once') {
        throw new SecretError('The command did not receive one-time approval. Do not retry without permission.', 'SECRET_APPROVAL_REQUIRED')
      }
      const policy = ctx.get('sandboxPolicy')
      if (ctx.shell.sandboxMode !== undefined && !policy) {
        throw new ToolContextUnavailableError('Secret use requires the session sandbox policy.')
      }
      const spec = ctx.shell.resolve({
        command, workdir, signal: exec.signal, spill: false, onExpiry: 'kill',
        sandboxPolicy: policy?.resolve({ session: exec.agent.session }),
      })
      if (spec.spill !== false) throw new ToolContextUnavailableError('This shell cannot disable output files.')
      exec.signal.throwIfAborted()
      let value: string | undefined
      try {
        value = (await ctx.credentials.resolve(ref))?.value
      } catch (cause) {
        throw providerFailure(cause)
      }
      if (!value || value.includes('\0')) throw unavailable()
      exec.signal.throwIfAborted()
      let result: ShellRunResult
      try {
        const child = await ctx.shell.execute({ ...spec, env: { ...spec.env, MESS_SECRET: value } })
        result = await child.result()
      } catch (cause) {
        exec.signal.throwIfAborted()
        // Provider diagnostics may contain the entire environment or captured stderr.
        throw new SecretError('Command outcome unknown. Check its effects before retrying.', 'SECRET_COMMAND_FAILED', { cause })
      }
      return renderResult(result, value, secret)
    },
  })

  ctx.tools.register(list)
  ctx.tools.register(run)

  // Discovery and refusals do not need access to credential values. The
  // command also filters its own execution-time value before returning, so
  // credential rotation cannot expose the value it actually received.
  ctx.on('tools/post-execute', async (exec, result, next) => {
    const decision = await next()
    if (references.size === 0 || exec.definition === list || (exec.definition === run && result.isError)) return decision
    const secrets = new Map<string, string>()
    try {
      for (const [alias, ref] of references) {
        const credential = await ctx.credentials.resolve(ref)
        if (credential?.value) secrets.set(credential.value, alias)
      }
    } catch (cause) {
      throw providerFailure(cause)
    }
    return redactResult(result, decision, secrets)
  })
}
