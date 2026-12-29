import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { expect, it, onTestFinished, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import { LocalBashExecutor } from '@deepseek-ai/dsh-bash-local'
import { brandString } from '@deepseek-ai/dsh-brand'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import LocalCredentialProvider from '@deepseek-ai/dsh-credentials-local'
import { createUserMessage, LlmAdapter, type GenerateOptions, type StreamChunk, type ToolCallId } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import LocalSubprocessRuntime from '@deepseek-ai/dsh-subprocess-local'
import { executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import { defineTool, type ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import ApprovalService, { type ApprovalOutcome } from '@deepseek-ai/dsh-user-approval'
import * as Secrets from '../src/index.ts'
import { redactResult } from '../src/redaction.ts'

const alias = 'secret://deploy-token'
const ref = credentialRef('EXAMPLE_DEPLOY_TOKEN')
const references = { 'deploy-token': ref, absent: 'EXAMPLE_ABSENT_TOKEN' }
const echo = 'printf "stdout=%s" "$MESS_SECRET"; printf "stderr=%s" "$MESS_SECRET" >&2'

class Model extends LlmAdapter {
  readonly requests: GenerateOptions[] = []
  command = echo

  override async * stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    this.requests.push(options)
    const step = this.requests.length
    if (step <= 2) {
      const name = step === 1 ? 'list_secrets' : 'run_with_secret'
      const args = step === 1 ? {} : { secret: alias, command: this.command }
      const id = brandString<ToolCallId>(`call-${step}`)
      yield { type: 'block-start', index: 0, blockType: 'tool-call' }
      yield { type: 'block-end', index: 0, block: { type: 'tool-call', id, name, arguments: JSON.stringify(args) } }
      yield { type: 'finish', reason: { kind: 'tool-calls' } }
      return
    }
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: 'Done.' } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

async function setup(maxOutputBytes = 4096) {
  const root = await mkdtemp(join(tmpdir(), 'named-secrets-'))
  const ctx = new Context()
  onTestFinished(async () => {
    await ctx.fiber.dispose()
    await rm(root, { recursive: true, force: true })
  })
  await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
  await ctx.plugin(LocalCredentialProvider, { dshHome: root, watch: false })
  await ctx.plugin(LocalSubprocessRuntime)
  await ctx.plugin(LocalBashExecutor, { maxOutputBytes })
  const value = `fixture.${randomUUID()}+$&`
  await ctx.credentials.set(ref, value)
  const call = (name: string, args: object = {}) => executeToolFixture(ctx, {
    name, arguments: args, signal: new AbortController().signal, callId: brandString<ToolCallId>(randomUUID()),
  })
  return { ctx, root, value, call }
}

async function prepareTurn(approval: ApprovalOutcome, maxOutputBytes?: number) {
  const fixture = await setup(maxOutputBytes)
  const { ctx, root } = fixture
  await ctx.plugin(ApprovalService)
  await ctx.plugin(Secrets, { references })
  const launch = ctx.shell.execute.bind(ctx.shell)
  const execute = vi.spyOn(ctx.shell, 'execute')
  const approve = vi.fn(async () => approval)
  ctx.on('approval/request', approve)
  const results: ToolExecutionResult[] = []
  ctx.on('tools/result', (_exec, result) => { results.push(result) })
  const driver = await mountAgentLoopTestHarness(ctx)
  const model = new Model()
  ctx.llm.registerAdapter(['mock'], model)
  const agent = await driver.create(brandString<SessionId>(randomUUID()), { provider: 'mock', model: 'mock' }, { cwd: root })
  const idle = Promise.withResolvers<undefined>()
  ctx.on('agent/status', (event) => {
    if (event.agent === agent && event.status === 'idle') idle.resolve(undefined)
  })
  async function run(command = echo) {
    model.command = command
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'Use the deployment credential.' }], source: { kind: 'user' } }))
    await idle.promise
    return { ...fixture, results, requests: model.requests, log: await agent.session.readEvents(), approve, execute }
  }
  return { ...fixture, agent, approve, launch, execute, run }
}

async function runTurn(approval: ApprovalOutcome, maxOutputBytes?: number) {
  return (await prepareTurn(approval, maxOutputBytes)).run()
}

it('passes the value to the child and publishes only its alias in results, the log and the next model request', async () => {
  const { results, requests, log, approve, execute, value } = await runTurn('allowed-once')
  expect(approve).toHaveBeenCalledOnce()
  expect(execute).toHaveBeenCalledOnce()
  const spec = execute.mock.calls[0]?.[0]
  expect(spec?.env?.MESS_SECRET === value).toBe(true)
  expect(spec?.command).toBe(echo)
  expect(spec?.spill).toBe(false)
  expect(approve.mock.invocationCallOrder[0]).toBeLessThan(execute.mock.invocationCallOrder[0]!)
  expect(results).toHaveLength(2)
  expect(results[0]).toMatchObject({ isError: false, value: [alias] })
  const output = `stdout=${alias}\n[stderr]\nstderr=${alias}\n[exit code: 0]`
  expect(results[1]).toMatchObject({ isError: false, value: output, content: [{ type: 'text', text: output }] })
  expect(requests).toHaveLength(3)
  expect(requests[2]?.messages).toContainEqual(expect.objectContaining({ role: 'tool', content: [{ type: 'text', text: output }] }))
  expect(log.filter(event => event.type === 'tool/result')).toHaveLength(2)
  for (const surface of [results, log, requests]) {
    const text = JSON.stringify(surface)
    expect(text).toContain(alias)
    expect(text.includes(value)).toBe(false)
    expect(text).not.toContain(ref)
  }
})

it('redacts env output in tool results, session events and every model request', async () => {
  const { run } = await prepareTurn('allowed-once')
  // Keep the rest of the process environment out of the fixture.
  const { results, log, requests, value } = await run("env | grep '^MESS_SECRET='")
  for (const surface of [results, log, requests]) {
    const text = JSON.stringify(surface)
    expect(text.includes(value)).toBe(false)
    expect(text).toContain(`MESS_SECRET=${alias}`)
  }
})

it('filters encoded stdout and reversed stderr even if the credential rotates after launch', async () => {
  const { ctx, launch, execute, run } = await prepareTurn('allowed-once')
  const value = `??>${randomUUID()} é /+&`
  await ctx.credentials.set(ref, value)
  execute.mockImplementationOnce(async (spec) => {
    const child = await launch(spec)
    await ctx.credentials.set(ref, randomUUID())
    return child
  })
  const { results, log, requests } = await run(
    "node -e 'const v = process.env.MESS_SECRET, b = Buffer.from(v); "
    + 'console.log(b.toString("base64"), b.toString("base64url"), b.toString("hex"), encodeURIComponent(v)); '
    + "console.error([...v].reverse().join(\"\"))'",
  )
  const bytes = Buffer.from(value)
  const forms = [value, bytes.toString('base64'), bytes.toString('base64url'), bytes.toString('hex'),
    encodeURIComponent(value), [...value].reverse().join('')]
  for (const surface of [results, log, requests]) {
    const text = JSON.stringify(surface)
    expect(forms.some(form => text.includes(form))).toBe(false)
    expect(text).toContain([alias, alias, alias, alias].join(' '))
  }
  expect(results[1]).toMatchObject({
    isError: false, value: `${alias} ${alias} ${alias} ${alias}\n\n[stderr]\n${alias}\n\n[exit code: 0]`,
  })
})

it('withholds a whole command result for a large interior fragment alongside a complete echo', async () => {
  const { run } = await prepareTurn('allowed-once')
  const { results, log, requests, value } = await run('printf "%s" "$MESS_SECRET"; printf "partial=%s" "${MESS_SECRET:13:12}" >&2')
  for (const surface of [results, log, requests]) {
    expect(JSON.stringify(surface).includes(value.slice(13, 25))).toBe(false)
  }
  expect(results[1]).toMatchObject({ isError: true, error: { info: { code: 'SECRET_OUTPUT_WITHHELD' } } })
})

it('uses the value at approval time and keeps it out of the next shell', async () => {
  const { ctx, approve, execute, run } = await prepareTurn('allowed-once')
  const rotated = randomUUID()
  approve.mockImplementationOnce(async () => {
    await ctx.credentials.set(ref, rotated)
    return 'allowed-once'
  })
  const { results, requests, log } = await run()
  expect(execute.mock.calls[0]?.[0].env?.MESS_SECRET === rotated).toBe(true)
  expect(JSON.stringify([results, requests, log]).includes(rotated)).toBe(false)
  const next = await ctx.shell.execute(ctx.shell.resolve({ command: 'test -z "$MESS_SECRET"' }))
  expect(await next.result()).toMatchObject({ timedOut: false, aborted: false, exitCode: 0 })
})

it('refuses a secret removed while the user considers the command', async () => {
  const { ctx, approve, execute, run } = await prepareTurn('allowed-once')
  approve.mockImplementationOnce(async () => {
    await ctx.credentials.unset(ref)
    return 'allowed-once'
  })
  const { results } = await run()
  expect(execute).not.toHaveBeenCalled()
  expect(results[1]).toMatchObject({ isError: true, error: { info: { name: 'SecretError', code: 'SECRET_UNAVAILABLE' } } })
})

it('drops a shell diagnostic containing the value and reports an unknown outcome', async () => {
  const { execute, run, value } = await prepareTurn('allowed-once')
  execute.mockRejectedValueOnce(new Error(value))
  const { results, requests, log } = await run()
  expect(results[1]).toMatchObject({ isError: true, error: { info: { name: 'SecretError', code: 'SECRET_COMMAND_FAILED' } } })
  expect(JSON.stringify([results, requests, log]).includes(value)).toBe(false)
})

it('cancels before spawn when the agent stops during credential lookup', async () => {
  const { ctx, agent, execute, run, value } = await prepareTurn('allowed-once')
  vi.spyOn(ctx.credentials, 'resolve').mockImplementationOnce(async () => {
    agent.cancel({ kind: 'user' })
    return { source: 'fixture', value }
  })
  await run()
  expect(execute).not.toHaveBeenCalled()
})

it('withholds partial values from both truncated streams', async () => {
  const { results } = await runTurn('allowed-once', 10)
  expect(results[1]).toMatchObject({
    value: '[output omitted: capture limit exceeded]\n[stderr]\n[output omitted: capture limit exceeded]\n[exit code: 0]',
  })
})

it('denies a command when there is no approval', async () => {
  const { results, log, execute } = await runTurn('unavailable')
  expect(execute).not.toHaveBeenCalled()
  expect(results[1]).toMatchObject({ isError: true, error: { info: { name: 'SecretError', code: 'SECRET_APPROVAL_REQUIRED' } } })
  expect(log.some(event => event.type === 'approval/decided' && event.data.outcome === 'unavailable')).toBe(true)
})

it('never resolves unknown names or lists values and withdraws both tools on disposal', async () => {
  const { ctx, call } = await setup()
  const resolve = vi.spyOn(ctx.credentials, 'resolve')
  const run = vi.spyOn(ctx.shell, 'execute')
  expect(ctx.tools.get('list_secrets')).toBeUndefined()
  expect(ctx.tools.get('run_with_secret')).toBeUndefined()
  const fiber = await ctx.plugin(Secrets, { references })
  expect(await call('list_secrets')).toMatchObject({ isError: false, value: [alias] })
  for (const secret of ['secret://other', ref, 'secret://constructor']) {
    const result = await call('run_with_secret', { command: echo, secret })
    expect(result).toMatchObject({ isError: true, error: { info: { name: 'SecretError', code: 'SECRET_UNAVAILABLE' } } })
    expect(JSON.stringify(result)).not.toContain(alias)
  }
  expect(resolve).not.toHaveBeenCalled()
  expect(run).not.toHaveBeenCalled()
  await fiber.dispose()
  expect(ctx.tools.get('list_secrets')).toBeUndefined()
  expect(ctx.tools.get('run_with_secret')).toBeUndefined()
})

it('keeps credential provider diagnostics private', async () => {
  const { ctx, value, call } = await setup()
  await ctx.plugin(Secrets, { references })
  vi.spyOn(ctx.credentials, 'describe').mockRejectedValue(new Error(value))
  const result = await call('list_secrets')
  expect(result).toMatchObject({ isError: true, error: { info: { name: 'SecretError', code: 'SECRET_PROVIDER_FAILED' } } })
  expect(JSON.stringify(result).includes(value)).toBe(false)
})

it('redacts other tools before rendering and discards unsafe diagnostics only while enabled', async () => {
  const { ctx, value, call } = await setup()
  ctx.tools.register(defineTool({
    name: 'sample_output',
    description: 'Return synthetic data.',
    parameters: { fail: { type: 'boolean' } },
    output: {
      schema: { type: 'object', additionalProperties: false, properties: { lines: { type: 'array', items: { type: 'string' }, required: true } } },
      render: (_args, data) => [{ type: 'text', text: data.lines.join(' ') }],
    },
    async execute({ fail }) {
      if (fail) throw new Error(value)
      return { lines: ['example', value, value] }
    },
  }))
  expect(JSON.stringify(await call('sample_output')).includes(value)).toBe(true)
  const plugin = await ctx.plugin(Secrets, { references })
  const result = await call('sample_output')
  expect(JSON.stringify(result).includes(value)).toBe(false)
  expect(result).toMatchObject({
    isError: false, value: { lines: ['example', alias, alias] }, content: [{ type: 'text', text: `example ${alias} ${alias}` }],
  })
  const failure = await call('sample_output', { fail: true })
  expect(failure).toMatchObject({ isError: true, error: { info: { name: 'SecretError', code: 'SECRET_OUTPUT_WITHHELD' } } })
  expect(JSON.stringify(failure).includes(value)).toBe(false)
  await plugin.dispose()
  expect(JSON.stringify(await call('sample_output')).includes(value)).toBe(true)
})

it('rejects invalid mappings at load and invalid commands before execution', async () => {
  const { ctx, call } = await setup()
  expect(() => Secrets.apply(ctx, { references: { 'bad/name': ref } })).toThrow(
    expect.objectContaining({ name: 'SecretError', code: 'SECRET_CONFIG_INVALID' }),
  )
  await ctx.plugin(Secrets, { references })
  expect(ctx.tools.get('list_secrets')?.presentCall?.({})).toMatchObject({ title: 'List secret names' })
  const args = { secret: alias, command: 'deploy-check' }
  expect(ctx.tools.get('run_with_secret')?.presentCall?.(args)).toMatchObject({ title: args.command, description: alias })
  expect(await call('run_with_secret', { ...args, command: ' ' })).toMatchObject({
    isError: true, error: { info: { name: 'ToolArgsError', code: 'INVALID_ARGS' } },
  })
  expect(await call('run_with_secret', args)).toMatchObject({
    isError: true, error: { info: { name: 'ToolContextUnavailableError', code: 'TOOL_CONTEXT_UNAVAILABLE' } },
  })
})

it.each(['policy', 'spill'])('refuses before lookup when the shell lacks the requested %s protection', async (missing) => {
  const { ctx, run, execute } = await prepareTurn('allowed-once')
  const resolve = vi.spyOn(ctx.credentials, 'resolve')
  if (missing === 'policy') {
    vi.spyOn(ctx.shell, 'sandboxMode', 'get').mockReturnValue('read-only')
  } else {
    const spec = ctx.shell.resolve({ command: 'true' })
    vi.spyOn(ctx.shell, 'resolve').mockReturnValue(spec)
  }
  const { results } = await run()
  expect(execute).not.toHaveBeenCalled()
  expect(resolve).not.toHaveBeenCalled()
  expect(results[1]).toMatchObject({
    isError: true, error: { info: { name: 'ToolContextUnavailableError', code: 'TOOL_CONTEXT_UNAVAILABLE' } },
  })
})

it.each(['before', 'after'])('fails closed on credential lookup failure %s execution', async (stage) => {
  const { ctx, run, execute, value } = await prepareTurn('allowed-once')
  const resolve = vi.spyOn(ctx.credentials, 'resolve')
  if (stage === 'after') resolve.mockResolvedValueOnce({ value, source: 'fixture' })
  resolve.mockRejectedValue(new Error(value))
  const { results, requests, log } = await run()
  expect(execute).toHaveBeenCalledTimes(stage === 'before' ? 0 : 1)
  expect(results[1]).toMatchObject({ isError: true, error: { info: { name: 'SecretError', code: 'SECRET_PROVIDER_FAILED' } } })
  expect(JSON.stringify([results, requests, log]).includes(value)).toBe(false)
})

it.each(['abort', 'timeout'])('reports a shell %s without exposing captured data', async (reason) => {
  const { ctx, run, execute, value } = await prepareTurn('allowed-once')
  const child = await ctx.shell.execute(ctx.shell.resolve({ command: 'true' }))
  const base = await child.result()
  vi.spyOn(child, 'result').mockResolvedValue({
    ...base, exitCode: null, signal: 'SIGTERM', timedOut: reason === 'timeout', aborted: reason === 'abort',
    stdout: { ...base.stdout, text: value }, sandbox: { mode: 'read-only', denied: true },
  })
  execute.mockResolvedValueOnce(child)
  const { results, requests, log } = await run()
  expect(JSON.stringify([results, requests, log]).includes(value)).toBe(false)
  if (reason === 'abort') {
    expect(results[1]).toMatchObject({ isError: true, error: { info: { name: 'AbortError', code: 'ABORTED' } } })
  } else {
    expect(results[1]).toMatchObject({
      isError: false, value: `${alias}\n[sandbox: file access denied]\n[timed out]\n[killed by signal: SIGTERM]`,
    })
  }
})

it('redacts UTF-8 encodings and reversed Unicode code points in nested tool values', () => {
  const value = '??>??/ !é(🙂)*~x'
  const bytes = Buffer.from(value)
  const base64 = bytes.toString('base64')
  const url = bytes.toString('base64url')
  expect(base64).not.toBe(url)
  const forms = [
    base64, base64.slice(0, -2), url, `${url}==`, bytes.toString('hex'), bytes.toString('hex').toUpperCase(),
    encodeURIComponent(value), new URLSearchParams({ v: value }).toString().slice(2),
    '%3f%3f%3e%3f%3f%2f%20%21%c3%a9%28%f0%9f%99%82%29%2a~x', 'x~*)🙂(é! /??>??',
  ]
  const result = { isError: false as const, value: { lines: forms }, content: [] }
  const secrets = new Map([[value, alias]])
  expect(redactResult(result, { kind: 'accept' }, secrets)).toEqual({
    kind: 'accept', value: { lines: forms.map(() => alias) },
  })
})

it('redacts Base64 wrapped at 76 columns by command-line encoders', () => {
  const value = randomUUID() + randomUUID()
  const base64 = Buffer.from(value).toString('base64')
  const secrets = new Map([[value, alias]])
  for (const newline of ['\n', '\r\n']) {
    const result = { isError: false as const, content: [], value: base64.slice(0, 76) + newline + base64.slice(76) }
    expect(redactResult(result, { kind: 'accept' }, secrets)).toEqual({ kind: 'accept', value: alias })
  }
})

it('withholds fragments in values and rendered content at the length boundary', () => {
  const value = 'abcdefghijklmnoP'
  const secrets = new Map([[value, alias]])
  const accept = { kind: 'accept' as const }
  const result = { isError: false as const, value, content: [] }
  for (const fragment of [value.slice(0, 12), value.slice(2, 14), value.slice(-12)]) {
    expect(redactResult({ ...result, value: [value, fragment] }, accept, secrets)).toMatchObject({ kind: 'block' })
    expect(redactResult({ ...result, content: [{ type: 'text', text: fragment }] }, accept, secrets)).toMatchObject({ kind: 'block' })
  }
  expect(redactResult({ ...result, value: value.slice(-11) }, accept, secrets)).toBe(accept)
  const shorter = new Map([[value.slice(0, 15), alias]])
  expect(redactResult({ ...result, value: value.slice(0, 12) }, accept, shorter)).toBe(accept)
})

it('withholds encoded metadata, keys and policy feedback without rewriting safe decisions', () => {
  const value = randomUUID()
  const secrets = new Map([[value, alias]])
  const text = Buffer.from(value).toString('base64')
  const result = { isError: false as const, value: 'safe', content: [] }
  const accept = { kind: 'accept' as const }
  const block = { kind: 'block' as const, feedback: [{ type: 'text' as const, text: 'refused' }] }
  expect(redactResult(result, accept, new Map())).toBe(accept)
  expect(redactResult(result, block, secrets)).toBe(block)
  for (const decision of [
    redactResult({ ...result, meta: { details: text } }, accept, secrets),
    redactResult({ ...result, value: { [text]: 1 } }, accept, secrets),
    redactResult(result, { ...block, feedback: [{ type: 'text', text }] }, secrets),
    redactResult(result, { ...accept, content: [{ type: 'text', text }] }, secrets),
  ]) {
    expect(decision).toMatchObject({ kind: 'block', info: { code: 'SECRET_OUTPUT_WITHHELD' } })
    expect(JSON.stringify(decision).includes(text)).toBe(false)
  }
})

it('redacts longer overlapping values first and preserves safe context', () => {
  const secrets = new Map([['fixture', 'secret://short'], ['fixture-long', alias]])
  const result = { isError: false as const, value: 'safe', content: [] }
  const decision = { kind: 'accept' as const, value: [null, 'fixture-long', 'fixture'], additionalContexts: [] }
  expect(redactResult(result, decision, secrets)).toEqual({ ...decision, value: [null, alias, 'secret://short'] })
  expect(redactResult(result, { kind: 'accept', value: 'fixture-long' }, secrets)).toEqual({ kind: 'accept', value: alias })
  const diagnostic = { ...result, content: [{ type: 'text' as const, text: 'fixture' }] }
  expect(redactResult(diagnostic, { kind: 'accept' }, secrets)).toMatchObject({ kind: 'block' })
  expect(redactResult(result, { kind: 'accept', value: { 'fixture-long': true } }, secrets)).toMatchObject({
    kind: 'block', info: { name: 'SecretError', code: 'SECRET_OUTPUT_WITHHELD' },
  })
})
