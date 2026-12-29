/** Opt-in, session-bound OpenBao KV v2 provider for named secrets. @module */
import { readFileSync } from 'node:fs'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { isCredentialKeySegment } from '@deepseek-ai/dsh-credentials'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { OpenBaoError, transport } from './http.ts'
import { Access, type KeycloakSession, segment } from './session.ts'

export type { KeycloakSession } from './session.ts'
export { OpenBaoError } from './http.ts'

/** Loader identity. */
export const name = 'credentials-openbao'

/** Only the administrator chooses the server, role and KV locations. */
export interface Config {
  /** HTTPS origin without a path, credentials, query or fragment. */
  address: string
  /** Optional PEM trust anchor for a private certificate authority. */
  caFile?: string
  /** JWT authentication mount. */
  authMount: string
  /** Role bound to the Keycloak issuer and audience. */
  role: string
  /** Public names mapped to one field each. A complete path segment may be {user}. */
  secrets: Record<string, {
    /** Only KV v2 reads are supported. */
    engine: 'kv-v2'
    /** Single KV mount segment. */
    mount: string
    /** Relative logical path within the mount. */
    path: string
    /** Required string field in the current version. */
    field: string
  }>
}

/** Static tokens are not configuration. */
export const Config: z<Config> = z.object({
  address: z.string().required(),
  caFile: z.string(),
  authMount: z.string().default('jwt'),
  role: z.string().required(),
  secrets: z.dict(z.object({
    engine: z.const('kv-v2').required(),
    mount: z.string().required(),
    path: z.string().required(),
    field: z.string().required(),
  })).default({}),
})

/**
 * Session-bound, revocable access. Callers must discard values after use.
 */
export interface OpenBaoAccess {
  readonly subject: string
  readonly signal: AbortSignal
  list(signal: AbortSignal): Promise<string[]>
  read(name: string, signal: AbortSignal): Promise<string | undefined>
  filteringValues(signal: AbortSignal): Promise<Map<string, string>>
}

/** Host-only bridge. An identity change replaces the previous binding atomically. */
export interface OpenBaoSource {
  /**
   * Bind one authenticated identity and invalidate the previous binding.
   * @param session - harness session identifier.
   * @param identity - current signed-in host session with a fresh JWT callback.
   */
  signIn(session: SessionId, identity: KeycloakSession): void
  /**
   * Cancel in-flight access and discard the token for a session.
   * @param session - harness session identifier.
   */
  logout(session: SessionId): void
  /**
   * Look up a live binding without contacting the server.
   * @param session - harness session identifier.
   * @returns session-bound access, or undefined when signed out.
   */
  forSession(session: SessionId): OpenBaoAccess | undefined
  /**
   * Check whether an administrator configured an exact public name.
   * @param name - complete secret URI.
   * @returns whether the name is configured, independent of permissions.
   */
  has(name: string): boolean
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    openbao: OpenBaoSource
  }
}

function validate(config: Config): string {
  const invalid = () => new OpenBaoError()
  if (!/^https:\/\/[^/?#@\\\s]+\/?$/.test(config.address) || !segment(config.authMount) || !segment(config.role)
    || Object.keys(config).some(key => !['address', 'authMount', 'caFile', 'role', 'secrets'].includes(key))) throw invalid()
  for (const [alias, item] of Object.entries(config.secrets)) {
    if (!isCredentialKeySegment(alias) || item.engine !== 'kv-v2' || !segment(item.mount) || !segment(item.field)
      || !item.path.split('/').every(part => part === '{user}' || segment(part))
      || Object.keys(item).some(key => !['engine', 'mount', 'path', 'field'].includes(key))) throw invalid()
  }
  return new URL(config.address).origin
}

/**
 * Bind the current Keycloak session without storing grants in ctx.credentials.
 * @param ctx - host plugin scope.
 * @param config - administrator-owned endpoint and paths.
 */
export function apply(ctx: Context, config: Config): void {
  const address = validate(config)
  const send = transport(address, config.caFile ? readFileSync(config.caFile) : undefined)
  const names = new Set(Object.keys(config.secrets).map(alias => `secret://${alias}`))
  const sessions = new Map<SessionId, { access: Access; clear: () => void }>()
  let disposed = false
  function logout(id: SessionId) {
    sessions.get(id)?.clear()
  }
  ctx.provide('openbao', {
    has: alias => names.has(alias),
    forSession: id => sessions.get(id)?.access,
    logout,
    signIn(id, identity) {
      logout(id)
      if (disposed || identity.loggedOut.aborted) throw new OpenBaoError('signin')
      const lifetime = new AbortController()
      const access = new Access(config, send, identity, lifetime.signal)
      const clear = () => {
        sessions.delete(id)
        identity.loggedOut.removeEventListener('abort', clear)
        lifetime.abort()
      }
      sessions.set(id, { access, clear })
      identity.loggedOut.addEventListener('abort', clear, { once: true })
    },
  })
  ctx.on('session/disposed', session => logout(session.id))
  ctx.effect(() => () => {
    disposed = true
    for (const binding of sessions.values()) binding.clear()
  }, 'openbao.clearSessions')
}
