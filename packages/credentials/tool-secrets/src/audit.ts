/** Optional SIEM JSON lines. Never serialize arbitrary input or diagnostics. @module */
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import { HarnessError } from '@deepseek-ai/dsh-error'

type Event = 'listed' | 'approval.requested' | 'approval.granted' | 'approval.denied' | 'used' | 'failed' | 'redacted'
type Outcome = 'ok' | 'requested' | 'denied' | 'failed' | 'withheld' | 'filtered'

/**
 * Capture only a known alias and the command digest for a single invocation.
 * @param file - administrator-owned destination, omitted to disable export.
 * @param user - signed-in subject or local user marker.
 * @param session - harness session identifier if one exists.
 * @param secret - allowlisted name, never a caller-provided unknown name.
 * @param command - exact command to hash, absent for discovery.
 * @returns an awaited event writer with a closed set of fields.
 */
export function audit(
  file: string | undefined, user: string, session?: string, secret?: string, command?: string,
): (event: Event, result: Outcome) => Promise<void> {
  const commandHash = file && command ? createHash('sha256').update(command).digest('hex') : null
  return async (event: Event, result: Outcome) => {
    if (!file) return
    const row = { product: 'mess-harness', event: `secret.${event}`, time: new Date().toISOString(), user,
      session: session ?? null, secret: secret ?? null, commandHash, result }
    try {
      const flags = constants.O_APPEND | constants.O_CREAT | constants.O_WRONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
      const handle = await open(file, flags, 0o600)
      try {
        if (!(await handle.stat()).isFile()) throw new HarnessError('Expected a regular audit file.', 'SECRET_PROVIDER_FAILED')
        await handle.writeFile(`${JSON.stringify(row)}\n`)
      } finally {
        await handle.close()
      }
    } catch {
      throw new HarnessError('Secret audit unavailable. Check the audit destination and action before retrying.', 'SECRET_PROVIDER_FAILED')
    }
  }
}
