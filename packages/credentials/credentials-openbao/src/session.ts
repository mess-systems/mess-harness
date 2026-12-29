/** One signed-in user's OpenBao access for one harness session. @module */
import { OpenBaoError, record, type Transport } from './http.ts'
import type { Config } from './index.ts'

/** Supplied by the trusted host, never by the tool caller or a credential record. */
export interface KeycloakSession {
  readonly subject: string
  readonly loggedOut: AbortSignal
  accessToken(signal: AbortSignal): Promise<string | undefined>
}

interface Grant {
  token: string
  expires: number
  renewable: boolean
}

function grant(response: Record<string, unknown>, started: number): Grant {
  const auth = record(response.auth)
  const ttl = auth.lease_duration
  if (typeof auth.client_token !== 'string' || !auth.client_token || typeof ttl !== 'number' || !Number.isFinite(ttl) || ttl <= 0) {
    throw new OpenBaoError()
  }
  return { token: auth.client_token, expires: started + ttl * 1000, renewable: auth.renewable === true }
}

/**
 * Limit identity and mapping components to a single literal path segment.
 * @param text - candidate component.
 * @returns whether it is safe to substitute without introducing path syntax.
 */
export function segment(text: string): boolean {
  return /^[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/.test(text)
}

/** No KV fields are retained on this object. */
export class Access {
  #cached: Grant | undefined
  #pending: Promise<Grant> | undefined
  private readonly paths = new Map<string, { path: string; field: string }>()
  /** The signed-in host subject used by the validated path template. */
  readonly subject: string

  constructor(private readonly config: Config, private readonly send: Transport, private readonly identity: KeycloakSession,
    readonly signal: AbortSignal) {
    this.subject = identity.subject
    if (!segment(this.subject)) throw new OpenBaoError('signin')
    for (const [name, item] of Object.entries(config.secrets)) {
      const path = item.path.replaceAll('{user}', this.subject)
      this.paths.set(`secret://${name}`, { path: `${item.mount}/data/${path}`, field: item.field })
    }
    signal.addEventListener('abort', () => { this.#cached = undefined }, { once: true })
  }

  private async refresh(signal: AbortSignal): Promise<Grant> {
    const previous = this.#cached
    const now = Date.now()
    if (previous && previous.expires > now && previous.renewable) {
      try {
        return grant(await this.send('auth/token/renew-self', signal, previous.token, {}), now)
      } catch (error) {
        if (signal.aborted || !(error instanceof OpenBaoError)) throw new OpenBaoError()
        // A revoked or non-renewable grant needs a fresh JWT exchange.
      }
    }
    this.#cached = undefined
    try {
      const jwt = await this.identity.accessToken(signal)
      if (!jwt || signal.aborted) throw new OpenBaoError('signin')
      // OpenBao verifies the signature, issuer and audience. Also require the
      // signed token to belong to the host identity that selected these paths.
      const claims = record(JSON.parse(Buffer.from(jwt.split('.')[1] ?? '', 'base64url').toString('utf8')))
      if (claims.sub !== this.subject) throw new OpenBaoError('signin')
      const started = Date.now()
      const response = await this.send(`auth/${this.config.authMount}/login`, signal, undefined, { role: this.config.role, jwt })
      return grant(response, started)
    } catch (error) {
      if (error instanceof OpenBaoError && error.kind === 'failed') throw error
      throw new OpenBaoError('signin')
    }
  }

  private async token(signal: AbortSignal): Promise<string> {
    signal.throwIfAborted()
    if (this.#cached && this.#cached.expires - Date.now() > 30_000) return this.#cached.token
    this.#pending ??= this.refresh(signal).finally(() => { this.#pending = undefined })
    const fresh = await this.#pending
    signal.throwIfAborted()
    if (fresh.expires <= Date.now()) throw new OpenBaoError('signin')
    this.#cached = fresh
    return fresh.token
  }

  /**
   * Return allowed names without a KV read or a mount listing.
   * @param caller - cancellation from the current operation.
   * @returns sorted names with read capability.
   */
  async list(caller: AbortSignal): Promise<string[]> {
    if (!this.paths.size) return []
    const signal = AbortSignal.any([caller, this.signal])
    const paths = [...new Set([...this.paths.values()].map(item => item.path))]
    const response = await this.send('sys/capabilities-self', signal, await this.token(signal), { paths })
    signal.throwIfAborted()
    const permissions = record(response.data)
    const names: string[] = []
    for (const [name, { path }] of this.paths) {
      const rights = permissions[path]
      if (!Array.isArray(rights)) throw new OpenBaoError()
      if (rights.includes('read') && !rights.includes('deny')) names.push(name)
    }
    return names.sort()
  }

  /**
   * Read exactly one administrator-selected KV v2 field after approval or a capability check.
   * @param name - public name chosen from the mapping.
   * @param caller - cancellation from the current operation.
   * @returns the field value or undefined for a missing or denied name.
   */
  async read(name: string, caller: AbortSignal): Promise<string | undefined> {
    const entry = this.paths.get(name)
    if (!entry) return undefined
    const signal = AbortSignal.any([caller, this.signal])
    try {
      const response = await this.send(entry.path, signal, await this.token(signal))
      signal.throwIfAborted()
      const fields = record(record(response.data).data)
      const value = fields[entry.field]
      if (!Object.hasOwn(fields, entry.field) || typeof value !== 'string' || !value || value.includes('\0')) throw new OpenBaoError()
      return value
    } catch (error) {
      if (error instanceof OpenBaoError && (error.kind === 'denied' || error.kind === 'missing')) return undefined
      throw new OpenBaoError(error instanceof OpenBaoError ? error.kind : 'failed')
    }
  }

  /**
   * Load readable fields only for the caller's current filter pass.
   * @param signal - cancellation from the result filter.
   * @returns a per-call map of readable values to public names.
   */
  async filteringValues(signal: AbortSignal): Promise<Map<string, string>> {
    const values = new Map<string, string>()
    for (const name of await this.list(signal)) {
      const value = await this.read(name, signal)
      if (value === undefined) throw new OpenBaoError()
      values.set(value, name)
    }
    return values
  }
}
