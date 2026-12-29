/** Native tool invocation with the production workspace resolver and result projection. */
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import type { ToolCallId } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import { expect, it, onTestFinished } from 'vitest'
import * as Visual from '../src/index.ts'
import { validateSvg, validateWidget, validatePng } from '../src/validate.ts'

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><circle cx="24" cy="24" r="8"/></svg>'
const manifest = { version: 1, title: 'Signal', kind: 'svg', source: 'dot.svg', poster: 'dot.svg', alt: 'One dot.', sources: [] }
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1S0AAAAASUVORK5CYII=', 'base64')

async function setup(maxBytes = 1024) {
  const root = await mkdtemp(join(tmpdir(), 'harness-visual-'))
  const ctx = new Context()
  onTestFinished(async () => {
    await ctx.fiber.dispose()
    await rm(root, { recursive: true, force: true })
  })
  await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
  const plugin = ctx.plugin(Visual, { maxBytes })
  await plugin
  const driver = await mountAgentLoopTestHarness(ctx)
  const agent = await driver.create(brandString<SessionId>(randomUUID()), {}, { cwd: root })
  const call = (overrides: object = {}, detached = false) => executeToolFixture(ctx, {
    name: 'visual_show', signal: new AbortController().signal, callId: brandString<ToolCallId>(randomUUID()),
    arguments: { ...manifest, ...overrides }, ...detached ? {} : { agent },
  })
  const write = (name: string, data: string | Buffer) => writeFile(join(root, name), data)
  await write('dot.svg', svg)
  return { root, ctx, agent, call, write, plugin }
}

it('retains the actual displayed bytes, returns only a text receipt and unregisters on disposal', async () => {
  const { call, ctx, write, plugin, agent } = await setup()
  const result = await call()
  await write('dot.svg', '<invalid/>')
  expect(result).toMatchObject({ isError: false, content: [{ type: 'text', text: 'Displayed Signal. One dot.' }],
    meta: { ...manifest, sourceText: '', posterBase64: Buffer.from(svg).toString('base64') } })
  expect((await call()).isError).toBe(true)
  await plugin.dispose()
  expect(ctx.tools.get('visual_show', agent)).toBeUndefined()
})

it('pairs approved sources with their snapshots and keeps raster files binary', async () => {
  const { call, write } = await setup()
  for (const [kind, source, sourceText] of [
    ['widget', 'steps.json', '{"widget":"steps","steps":[{"title":"Check","text":"Inspect the request."}]}'],
    ['diagram', 'flow.mmd', 'flowchart LR\nA --> B'],
    ['html', 'view.html', '<b>test</b><script>document.body.append(42)</script>'],
  ] as const) {
    await write(source, sourceText)
    expect(await call({ kind, source })).toMatchObject({ isError: false, meta: { kind, sourceText } })
  }
  await write('dot.png', png)
  expect(await call({ kind: 'image', source: 'dot.png', poster: 'dot.png' })).toMatchObject({
    isError: false, meta: { posterBase64: png.toString('base64') },
  })
})

it('rejects unsupported manifests, missing files, non-UTF-8 sources and detached calls', async () => {
  const { call, write } = await setup()
  for (const input of [{ version: 2 }, { kind: 'video' }, { alt: ' ' }, { sources: [''] },
    { source: '../dot.svg' }, { poster: 'https://example.org/dot.svg' }, { source: 'other.svg' },
    { kind: 'html', source: 'absent.html' }, { kind: 'diagram', source: 'test.mmd', poster: 'flow.png' }]) {
    expect((await call(input)).isError).toBe(true)
  }
  expect((await call({}, true)).isError).toBe(true)
  for (const bytes of [Buffer.of(255), Buffer.alloc(0)]) {
    await write('dot.svg', bytes)
    expect((await call()).isError).toBe(true)
  }
})

it('enforces a combined byte budget without retaining a truncated visual', async () => {
  const { call, write } = await setup(Buffer.byteLength(svg))
  expect((await call()).isError).toBe(false)
  await write('view.html', 'x')
  expect((await call({ kind: 'html', source: 'view.html' })).isError).toBe(true)
  await write('dot.svg', svg + ' ')
  expect((await call()).isError).toBe(true)
})

it.skipIf(process.platform === 'win32')('rejects aliases and canonical escapes via a parent symlink', async () => {
  const { root, call } = await setup()
  await symlink('dot.svg', join(root, 'link.svg'))
  await symlink(tmpdir(), join(root, 'outside'))
  for (const file of ['link.svg', 'outside/item.svg']) {
    expect((await call({ source: file, poster: file })).isError).toBe(true)
  }
})

it.each(['<script>window.alert(1)</script>', '<image href="https://example.org/x"/>', '<rect onclick="x()"/>',
  '<style>@import "x";</style>', '<use href="x.svg#x"/>', '<animate attributeName="href"/>', '<foreignObject/>',
  '<style>.a{fill:url(https://example.org)}</style>', '<g>'])('rejects active, external or malformed SVG %s', (item) => {
  expect(() => validateSvg(svg.replace('</svg>', item + '</svg>'))).toThrow()
})

it('validates the data-only catalog and the image envelope', () => {
  for (const payload of ['{', '{}', '{"widget":"steps","steps":[]}', '{"widget":"steps","steps":[{"title":"x","text":"y","html":"z"}]}']) {
    expect(() => validateWidget(payload)).toThrow()
  }
  expect(() => validatePng(Buffer.from(svg))).toThrow()
  expect(() => validateSvg('<!DOCTYPE svg>' + svg)).toThrow()
  expect(() => validateSvg(svg.replace('48 48', '0 0'))).toThrow()
})
