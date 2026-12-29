/** Bounded TLS transport. Neither server diagnostics nor request objects cross the provider boundary. @module */
import { request } from 'node:https'
import { HarnessError } from '@deepseek-ai/dsh-error'

/** A stable failure with no private request, response or exception attached. */
export class OpenBaoError extends HarnessError {
  constructor(readonly kind: 'failed' | 'signin' | 'denied' | 'missing' = 'failed') {
    super(kind === 'signin' ? 'Sign in again to access named secrets.' : 'Secret provider unavailable.', 'SECRET_PROVIDER_FAILED')
    this.name = 'OpenBaoError'
  }
}

/** One bounded request to the configured server, without redirects or diagnostic forwarding. */
export type Transport = (path: string, signal: AbortSignal, token?: string, body?: object) => Promise<Record<string, unknown>>

/**
 * Require a JSON object at each API boundary.
 * @param value - decoded field or response.
 * @returns the checked object for field selection.
 */
export function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new OpenBaoError()
  return value as Record<string, unknown>
}

/**
 * Create a single-origin transport. Node's HTTPS client never follows redirects.
 * @param address - validated HTTPS origin.
 * @param ca - optional public PEM trust anchor.
 * @returns a request function scoped to this origin.
 */
export function transport(address: string, ca?: Buffer): Transport {
  return async (path, signal, token, body) => {
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(10_000)])
    try {
      const response = await new Promise<import('node:http').IncomingMessage>((resolve, reject) => {
        const req = request(`${address}/v1/${path}`, {
          method: body ? 'POST' : 'GET', signal: deadline, agent: false, ca, rejectUnauthorized: true,
          headers: { 'content-type': 'application/json', ...token ? { 'X-Vault-Token': token } : {} },
        }, resolve)
        req.on('error', reject)
        req.end(body ? JSON.stringify(body) : undefined)
      })
      const status = response.statusCode
      if (status !== 200) {
        response.destroy()
        if (status === 400 && path.endsWith('/login')) throw new OpenBaoError('signin')
        if (status === 403) throw new OpenBaoError('denied')
        if (status === 404) throw new OpenBaoError('missing')
        throw new OpenBaoError()
      }
      const chunks: Buffer[] = []
      let size = 0
      for await (const chunk of response) {
        size += chunk.length
        if (size > 1024 * 1024) throw new OpenBaoError()
        chunks.push(chunk)
      }
      return record(JSON.parse(Buffer.concat(chunks).toString('utf8')))
    } catch (error) {
      if (error instanceof OpenBaoError) throw error
      throw new OpenBaoError()
    }
  }
}
