/** Model tools for one approved, foreground use of a named credential. @module */
import { isAbsolute } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { credentialRef, type CredentialRef, isCredentialKeySegment, isCredentialRefName } from '@deepseek-ai/dsh-credentials'
import type {} from '@deepseek-ai/dsh-credentials-openbao'
import { audit } from './audit.ts'
import { HarnessError } from '@deepseek-ai/dsh-error'
import type {} from '@deepseek-ai/dsh-sandbox-policy'
import type { CollectedOutput, ShellRunResult } from '@deepseek-ai/dsh-shell'
import { defineTool, TOOL_ABORTED, ToolArgsError, ToolContextUnavailableError } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-user-approval'
import type {} from '@deepseek-ai/dsh-working-directory'
import { createRedactor, redactResult, withheldMessage } from './redaction.ts'

/** Loader identity. */
export const name = 'tool-secrets'

/** Resolve the selected credential provider at call time. */
export const inject = ['shell', 'tools', 'workingDirectory']

/** Operator-controlled access to credential references. */
export interface Config {
  /** Public alias to credential reference. Omission exposes no names. */
  references: Record<string, string>
  /** Defaults to local. OpenBao requires a separately enabled credentials-openbao plugin. */
  source?: 'local' | 'openbao'
  /** Optional absolute destination for security events in JSON Lines format. */
  auditFile?: string
}

/** No credential is discoverable by default. */
export const Config: z<Config> = z.object({
  references: z.dict(z.string()).default({}),
  source: z.union(['local', 'openbao']).default('local'),
  auditFile: z.string().min(1),
})

type SecretErrorCode = 'SECRET_CONFIG_INVALID' | 'SECRET_UNAVAILABLE' | 'SECRET_APPROVAL_REQUIRED'
  | 'SECRET_PROVIDER_FAILED' | 'SECRET_COMMAND_FAILED' | 'SECRET_OUTPUT_WITHHELD'

class SecretError extends HarnessError {
  constructor(message: string, code: SecretErrorCode) {
    super(message, code)
    this.name = 'SecretError'
  }
}

function unavailable(): SecretError {
  return new SecretError('Secret unavailable. Use list_secrets to choose a configured name.', 'SECRET_UNAVAILABLE')
}

function providerFailure(cause: unknown): SecretError {
  const signIn = cause instanceof Error && 'kind' in cause && cause.kind === 'signin'
  return new SecretError(signIn ? 'Sign in again to access named secrets.'
    : 'Credential lookup failed. Check the provider and action before retrying.', 'SECRET_PROVIDER_FAILED')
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

function renderResult(result: ShellRunResult, value: string, alias: string) {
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
  return {
    output: lines.join('\n'),
    filtered: result.stdout.text !== lines[0] || result.stderr.text !== stderr,
  }
}

/**
 * Register name discovery and approved per-command injection. Both registrations
 * expire with the plugin. Values stay local to one execution.
 * @param ctx - scoped host services.
 * @param config - the complete allowlist for this instance.
 */
export function apply(ctx: Context, config: Config): void {
  if (config.auditFile !== undefined && !isAbsolute(config.auditFile)) {
    throw new SecretError('Choose an absolute path for the audit file.', 'SECRET_CONFIG_INVALID')
  }
  const remote = config.source === 'openbao'
  const current = new WeakMap<symbol, { value: string; alias: string; report: ReturnType<typeof audit> }>()
  const references = new Map<string, CredentialRef>(Object.entries(remote ? {} : config.references).map(([alias, ref]) => {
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
    async execute(_args, exec) {
      const session = exec.agent?.session.id
      const provider = remote ? ctx.get('openbao') : undefined
      const access = session && provider ? provider.forSession(session) : undefined
      const report = audit(config.auditFile, remote ? access?.subject ?? 'anonymous' : 'local', session)
      const names: string[] = []
      try {
        if (remote) {
          if (!provider) throw providerFailure(undefined)
          if (access) names.push(...await access.list(exec.signal))
        } else {
          for (const [alias, ref] of references) {
            if ((await ctx.get('credentials')?.describe(ref))?.configured) names.push(alias)
          }
        }
      } catch (cause) {
        await report('failed', 'failed')
        throw providerFailure(cause)
      }
      await report('listed', 'ok')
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
      const session = exec.agent?.session.id
      const provider = remote ? ctx.get('openbao') : undefined
      const access = session && provider ? provider.forSession(session) : undefined
      const ref = references.get(secret)
      const known = remote ? provider?.has(secret) : ref !== undefined
      const report = audit(config.auditFile, remote ? access?.subject ?? 'anonymous' : 'local', session, known ? secret : undefined, command)
      try {
        if (remote && !provider) throw providerFailure(undefined)
        if (!known) throw unavailable()
        if (!command.trim() || command.includes('\0')) throw new ToolArgsError(['Provide a non-empty shell command without NUL.'])
        if (!exec.agent) throw new ToolContextUnavailableError('Secret use requires an agent session.')
        const workdir = await ctx.workingDirectory.ensure(exec.agent, exec.signal)
        await report('approval.requested', 'requested')
        const approval = await ctx.get('approval')?.request({
          agent: exec.agent, toolName: exec.name, callId: exec.callId, signal: exec.signal,
          reason: `Give ${secret} to this command as MESS_SECRET in ${workdir}?\n${command}`,
        })
        if (approval !== 'allowed-once') {
          await report('approval.denied', 'denied')
          throw new SecretError('The command did not receive one-time approval. Do not retry without permission.', 'SECRET_APPROVAL_REQUIRED')
        }
        await report('approval.granted', 'ok')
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
          if (ref) {
            value = (await ctx.get('credentials')?.resolve(ref))?.value
          } else {
            if (!access || access.signal.aborted) throw new SecretError('Sign in again to access named secrets.', 'SECRET_PROVIDER_FAILED')
            value = await access.read(secret, exec.signal)
          }
        } catch (cause) {
          if (cause instanceof SecretError) throw cause
          throw providerFailure(cause)
        }
        if (!value || value.includes('\0')) throw unavailable()
        exec.signal.throwIfAborted()
        let result: ShellRunResult
        try {
          const signal = access ? AbortSignal.any([exec.signal, access.signal]) : exec.signal
          signal.throwIfAborted()
          const child = await ctx.shell.execute({ ...spec, signal, env: { ...spec.env, MESS_SECRET: value } })
          result = await child.result()
        } catch {
          exec.signal.throwIfAborted()
          // Provider diagnostics may contain the entire environment or captured stderr.
          throw new SecretError('Command outcome unknown. Check its effects before retrying.', 'SECRET_COMMAND_FAILED')
        }
        await report('used', result.exitCode === 0 && !result.aborted && !result.timedOut ? 'ok' : 'failed')
        const { output, filtered } = renderResult(result, value, secret)
        if (filtered) await report('redacted', 'filtered')
        if (remote) current.set(exec.token, { value, alias: secret, report })
        return output
      } catch (error) {
        if (error instanceof SecretError && error.code === 'SECRET_OUTPUT_WITHHELD') await report('redacted', 'withheld')
        await report('failed', 'failed')
        throw error
      }
    },
  })

  ctx.tools.register(list)
  ctx.tools.register(run)

  // A run uses the value it actually received, even if it rotated before
  // publication. Other tools get a fresh permission-filtered KV snapshot.
  ctx.on('tools/result', (exec) => { current.delete(exec.token) })
  ctx.on('tools/post-execute', async (exec, result, next) => {
    const used = current.get(exec.token)
    current.delete(exec.token)
    const decision = await next()
    if (exec.definition === list || (exec.definition === run && result.isError)) return decision
    const session = exec.agent?.session.id
    const access = remote && session ? ctx.get('openbao')?.forSession(session) : undefined
    const report = used?.report ?? audit(config.auditFile, remote ? access?.subject ?? 'anonymous' : 'local', session)
    let secrets = new Map<string, string>()
    try {
      if (used) {
        secrets.set(used.value, used.alias)
      } else if (remote) {
        if (!access || exec.definition === run) throw providerFailure(undefined)
        secrets = await access.filteringValues(exec.signal)
      } else {
        for (const [alias, ref] of references) {
          const credential = await ctx.get('credentials')?.resolve(ref)
          if (credential?.value) secrets.set(credential.value, alias)
        }
      }
    } catch (cause) {
      await report('failed', 'failed')
      throw providerFailure(cause)
    }
    const filtered = redactResult(result, decision, secrets)
    if (filtered !== decision) await report('redacted', filtered.kind === 'block' ? 'withheld' : 'filtered')
    return filtered
  })
}
