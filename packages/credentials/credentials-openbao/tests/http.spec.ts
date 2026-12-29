import { Readable } from 'node:stream'
import { expect, it, vi } from 'vitest'
import { transport } from '../src/http.ts'

const reply = vi.hoisted(() => vi.fn<() => Readable>())
vi.mock('node:https', () => ({
  request(_url: string, _options: object, resolve: (response: Readable) => void) {
    return { on() {}, end() { resolve(reply()) } }
  },
}))

const send = transport('https://openbao.example')
it.each([
  [302, 'failed'], [404, 'missing'], [502, 'failed'],
] as const)('discards HTTP %i diagnostics without following redirects', async (statusCode, kind) => {
  const response = Object.assign(Readable.from(['fixture']), { statusCode, headers: { location: 'https://other.example' } })
  reply.mockReturnValueOnce(response)
  await expect(send('kv/data/sample', new AbortController().signal)).rejects.toMatchObject({ kind })
  expect(response.destroyed).toBe(true)
  expect(reply).toHaveBeenCalledOnce()
  reply.mockClear()
})

it('rejects malformed or oversized responses', async () => {
  for (const body of ['{', 'null', '[]', 'x'.repeat(1024 * 1024 + 1)]) {
    reply.mockReturnValueOnce(Object.assign(Readable.from([Buffer.from(body)]), { statusCode: 200 }))
    await expect(send('kv/data/sample', new AbortController().signal)).rejects.toMatchObject({ kind: 'failed' })
  }
})
