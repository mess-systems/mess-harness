/** Disposable TLS dev server. All setup credentials and signing material stay in this fixture. */
import { spawn, spawnSync } from 'node:child_process'
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { request } from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { onTestFinished } from 'vitest'
import type { Config } from '@deepseek-ai/dsh-credentials-openbao'

export const hasBao = spawnSync('bao', ['version'], { stdio: 'ignore' }).status === 0

export async function devServer() {
  const dir = await mkdtemp(join(tmpdir(), 'bao-fixture-'))
  const log = join(dir, 'audit.jsonl')
  const settings = join(dir, 'server.hcl')
  await writeFile(settings, `audit "file" "fixture" {\n  options = { file_path = ${JSON.stringify(log)} }\n}\n`)
  const child = spawn('bao', ['server', `-config=${settings}`, '-dev', '-dev-tls', '-dev-no-store-token', `-dev-tls-cert-dir=${dir}`,
    '-dev-listen-address=localhost:0'], { env: { PATH: process.env.PATH, HOME: dir }, cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] })
  const stopped = once(child, 'close')
  onTestFinished(async () => {
    child.kill('SIGTERM')
    const timer = setTimeout(() => child.kill('SIGKILL'), 3000)
    try {
      await stopped
    } finally {
      clearTimeout(timer)
      await rm(dir, { recursive: true, force: true })
    }
  })

  // The dev banner prints :0 for the API and the actual port + 1 for the cluster listener.
  const ready = Promise.withResolvers<{ port: number; root: string }>()
  let banner = ''
  const inspect = (chunk: Buffer) => {
    banner += chunk.toString()
    const root = /Root Token:\s+(\S+)\r?\n/.exec(banner)?.[1]
    const cluster = /cluster address: "[^"]+:(\d+)"/.exec(banner)?.[1]
    if (root && cluster) ready.resolve({ port: Number(cluster) - 1, root })
  }
  for (const pipe of [child.stdout, child.stderr]) pipe.on('data', inspect)
  void stopped.then(() => ready.reject(new Error('OpenBao exited before startup.')))
  const timeout = setTimeout(() => ready.reject(new Error('OpenBao startup timed out.')), 10_000)
  const { port, root } = await ready.promise.finally(() => clearTimeout(timeout))
  for (const pipe of [child.stdout, child.stderr]) pipe.off('data', inspect)
  banner = ''
  const address = `https://localhost:${port}`
  const caFile = join(dir, 'vault-ca.pem')
  const ca = await readFile(caFile)
  const admin = (path: string, body?: object) => new Promise<string>((resolve, reject) => {
    const req = request(`${address}/v1/${path}`, {
      ca, method: body ? 'POST' : 'GET', headers: { 'X-Vault-Token': root, 'content-type': 'application/json' },
      signal: AbortSignal.timeout(5000),
    }, (response) => {
      let text = ''
      response.on('data', (chunk) => { text += chunk })
      response.on('end', () => {
        if (response.statusCode === 200 || response.statusCode === 204) resolve(text)
        else reject(new Error(`Dev server setup failed at ${path} (${response.statusCode})`))
      })
    })
    req.on('error', () => reject(new Error('Dev server TLS request failed.')))
    req.end(body ? JSON.stringify(body) : undefined)
  })

  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const issuer = 'https://identity.example/realms/test'
  const role = 'mess-harness'
  await admin('sys/auth/jwt', { type: 'jwt' })
  await admin('auth/jwt/config', {
    jwt_validation_pubkeys: [publicKey.export({ type: 'spki', format: 'pem' })], bound_issuer: issuer,
  })
  const mounts = JSON.parse(await admin('sys/auth'))
  const accessor = mounts.data['jwt/'].accessor
  await admin(`sys/policies/acl/${role}`, {
    policy: `path "secret/data/users/{{identity.entity.aliases.${accessor}.name}}/deploy-token" { capabilities = ["read"] }`,
  })
  await admin(`auth/jwt/role/${role}`, {
    role_type: 'jwt', user_claim: 'sub', bound_audiences: [role], token_policies: [role], token_ttl: '5m',
  })
  const first = randomUUID()
  const second = randomUUID()
  const write = (user: string, value: string) => admin(`secret/data/users/${user}/deploy-token`, { data: { value } })
  await write('first', first)
  await write('second', second)
  function jwt(subject: string, aud = role) {
    const encode = (data: object) => Buffer.from(JSON.stringify(data)).toString('base64url')
    const header = encode({ alg: 'RS256', typ: 'JWT' })
    const now = Math.floor(Date.now() / 1000)
    const payload = encode({ iss: issuer, sub: subject, aud, iat: now, nbf: now - 1, exp: now + 300 })
    const signed = `${header}.${payload}`
    return `${signed}.${sign('RSA-SHA256', Buffer.from(signed), privateKey).toString('base64url')}`
  }
  const entry = { engine: 'kv-v2' as const, mount: 'secret', path: 'users/{user}/deploy-token', field: 'value' }
  const config: Config = { address, caFile, authMount: 'jwt', role,
    secrets: { 'deploy-token': entry, restricted: { ...entry, path: 'users/second/deploy-token' } } }
  async function reads() {
    return (await readFile(log, 'utf8')).trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
      .filter(row => row.type === 'request' && row.request.path.startsWith('secret/data/') && row.request.operation === 'read').length
  }
  return { config, first, second, jwt, reads }
}
