import { randomUUID } from 'node:crypto'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { expect, it, onTestFinished, vi } from 'vitest'
import * as Provider from '../src/index.ts'
import { OpenBaoError, type Transport } from '../src/http.ts'
import { Access } from '../src/session.ts'

const alias = 'secret://sample'
const item = { engine: 'kv-v2' as const, path: 'users/{user}/sample', mount: 'kv', field: 'value' }
const config: Provider.Config = {
  address: 'https://openbao.example', role: 'test', authMount: 'jwt', secrets: { sample: item },
}
const path = 'kv/data/users/first/sample'
const login = 'auth/jwt/login'
const renew = 'auth/token/renew-self'

function fixture() {
  const lifetime = new AbortController()
  const subject = 'first'
  const accessToken = vi.fn(async (): Promise<string | undefined> =>
    `fixture.${Buffer.from(JSON.stringify({ sub: subject })).toString('base64url')}.${randomUUID()}`)
  const identity = { subject, loggedOut: lifetime.signal, accessToken }
  const send = vi.fn<Transport>()
  const access = new Access(config, send, identity, lifetime.signal)
  const read = () => access.read(alias, new AbortController().signal)
  return { access, accessToken, identity, send, read, lifetime }
}

function response(ttl: number, renewable: boolean) {
  return { auth: { client_token: randomUUID(), lease_duration: ttl, renewable } }
}

const field = () => ({ data: { data: { value: randomUUID() } } })

it('renews a near-expiry grant and reads a fresh KV field for every call', async () => {
  const { send, read, accessToken } = fixture()
  const grant = response(5, true)
  const renewed = response(300, true)
  send.mockResolvedValueOnce(grant).mockResolvedValueOnce(field()).mockResolvedValueOnce(renewed)
    .mockResolvedValueOnce(field()).mockResolvedValueOnce(field())
  const first = await read()
  expect(first === await read()).toBe(false)
  await read()
  expect(send.mock.calls.map(call => call[0])).toEqual([login, path, renew, path, path])
  expect(send.mock.calls[2]?.[2] === grant.auth.client_token).toBe(true)
  expect(send.mock.calls[3]?.[2] === renewed.auth.client_token).toBe(true)
  expect(accessToken).toHaveBeenCalledOnce()
})

it.each(['expired', 'rejected', 'nonrenewable'])('requests a fresh user JWT when the grant is %s', async (state) => {
  const { send, read, accessToken } = fixture()
  const clock = vi.spyOn(Date, 'now').mockReturnValue(1000)
  onTestFinished(() => { clock.mockRestore() })
  send.mockResolvedValueOnce(response(10, state !== 'nonrenewable')).mockResolvedValueOnce(field())
  if (state === 'rejected') send.mockRejectedValueOnce(new OpenBaoError('denied'))
  send.mockResolvedValueOnce(response(300, true)).mockResolvedValueOnce(field())
  await read()
  if (state === 'expired') clock.mockReturnValue(11_000)
  await read()
  const paths = send.mock.calls.map(call => call[0])
  expect(paths).toEqual(state === 'rejected' ? [login, path, renew, login, path] : [login, path, login, path])
  expect(accessToken).toHaveBeenCalledTimes(2)
})

it('shares a concurrent login within one session without caching values', async () => {
  const { send, read } = fixture()
  send.mockResolvedValueOnce(response(120, true)).mockResolvedValueOnce(field()).mockResolvedValueOnce(field())
  await Promise.all([read(), read()])
  expect(send.mock.calls.map(call => call[0])).toEqual([login, path, path])
})

it('rejects absent, mismatched and invalid JWTs before attempting KV reads', async () => {
  const { accessToken, send, read } = fixture()
  accessToken.mockResolvedValueOnce(undefined).mockResolvedValueOnce('invalid')
    .mockResolvedValueOnce(`fixture.${Buffer.from('{"sub":"other"}').toString('base64url')}.fixture`)
  for (let index = 0; index < 3; index++) await expect(read()).rejects.toMatchObject({ kind: 'signin' })
  expect(send).not.toHaveBeenCalled()
  send.mockRejectedValueOnce(new OpenBaoError('denied'))
  await expect(read()).rejects.toMatchObject({ kind: 'signin' })
  expect(send.mock.calls.map(call => call[0])).toEqual([login])
})

it('withholds unchecked results if a readable field disappears or the capability response is incomplete', async () => {
  const { access, send, lifetime } = fixture()
  send.mockResolvedValueOnce(response(300, true)).mockResolvedValueOnce({ data: { [path]: ['read'] } })
    .mockRejectedValueOnce(new OpenBaoError('missing')).mockResolvedValueOnce({ data: {} })
  await expect(access.filteringValues(lifetime.signal)).rejects.toThrow(OpenBaoError)
  await expect(access.list(lifetime.signal)).rejects.toThrow(OpenBaoError)
  expect(await access.read('secret://unknown', lifetime.signal)).toBeUndefined()
  expect(send.mock.calls.map(call => call[0])).toEqual([login, 'sys/capabilities-self', path, 'sys/capabilities-self'])
})

it('does not forward provider errors or accept malformed, empty or non-string fields', async () => {
  const { send, read } = fixture()
  send.mockResolvedValueOnce({ auth: {} })
  await expect(read()).rejects.toThrow(OpenBaoError)
  send.mockResolvedValueOnce(response(300, true))
  for (const value of [null, 2, '', 'invalid\0value']) {
    send.mockResolvedValueOnce({ data: { data: { value } } })
    await expect(read()).rejects.toThrow(OpenBaoError)
  }
  send.mockRejectedValueOnce(new Error(randomUUID()))
  await expect(read()).rejects.toThrow('Secret provider unavailable.')
})

it('invalidates previous access on user change, logout and disposal', async () => {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  const plugin = await ctx.plugin(Provider, config)
  const source = ctx.openbao
  const id = brandString<SessionId>(randomUUID())
  const { identity, lifetime } = fixture()
  source.signIn(id, identity)
  const first = source.forSession(id)!
  const next = fixture()
  source.signIn(id, { ...next.identity, subject: 'second' })
  lifetime.abort()
  expect(first.signal.aborted).toBe(true)
  expect(source.forSession(id)?.subject).toBe('second')
  source.logout(id)
  expect(source.forSession(id)).toBeUndefined()
  expect(() => source.signIn(id, identity)).toThrow(OpenBaoError)
  expect(() => source.signIn(id, { ...next.identity, subject: '../other' })).toThrow(OpenBaoError)
  source.signIn(id, next.identity)
  const remaining = source.forSession(id)!
  await plugin.dispose()
  expect(remaining.signal.aborted).toBe(true)
  expect(source.forSession(id)).toBeUndefined()
})

it('rejects unsafe server addresses, static credentials and traversal before opening a connection', async () => {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  for (const address of ['http://openbao.example', 'https://user@openbao.example', 'https://openbao.example/v1']) {
    expect(() => Provider.apply(ctx, { ...config, address })).toThrow(OpenBaoError)
  }
  const unexpected = { ...config, token: randomUUID() }
  expect(() => Provider.apply(ctx, unexpected)).toThrow(OpenBaoError)
  for (const part of ['.', '..', 'a//b', '%2e%2e', 'a\\b', '{other}', 'x?list=true', 'a#field']) {
    expect(() => Provider.apply(ctx, { ...config, secrets: { sample: { ...item, path: part } } })).toThrow(OpenBaoError)
  }
})

it('skips network calls for empty mappings', async () => {
  const { identity, lifetime, send } = fixture()
  const access = new Access({ ...config, secrets: {} }, send, identity, lifetime.signal)
  expect(await access.list(lifetime.signal)).toEqual([])
  expect(send).not.toHaveBeenCalled()
})

it('rejects a grant that has already expired during login', async () => {
  const { read, send } = fixture()
  const clock = vi.spyOn(Date, 'now').mockReturnValue(0)
  onTestFinished(() => { clock.mockRestore() })
  send.mockImplementationOnce(async () => {
    clock.mockReturnValue(2000)
    return response(1, false)
  })
  await expect(read()).rejects.toMatchObject({ kind: 'signin' })
  expect(send).toHaveBeenCalledOnce()
})

it('does not log in again on logout during renewal', async () => {
  const { read, send, lifetime, accessToken } = fixture()
  send.mockResolvedValueOnce(response(5, true)).mockResolvedValueOnce(field())
  await read()
  send.mockImplementationOnce(async () => {
    lifetime.abort()
    throw new OpenBaoError('denied')
  })
  await expect(read()).rejects.toThrow(OpenBaoError)
  expect(accessToken).toHaveBeenCalledOnce()
})
