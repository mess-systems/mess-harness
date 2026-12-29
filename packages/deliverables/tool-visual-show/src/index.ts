/** Capture an offline visual with its originating tool result. @module */
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-fs'
import type {} from '@deepseek-ai/dsh-working-directory'
import { defineTool, ToolArgsError, ToolContextUnavailableError } from '@deepseek-ai/dsh-tools'
import { validatePng, validateSvg, validateWidget } from './validate.ts'

/** Loader identity for the optional visual tool. */
export const name = 'tool-visual-show'

/** The filesystem and working directory belong to the invoking session. */
export const inject = ['tools', 'fs', 'workingDirectory']

/** Byte limit on the combined original file and poster before encoding. */
export interface Config {
  /** Maximum retained source bytes per call. */
  maxBytes: number
}

/** Limit retained history and bound reads even when a file changes during capture. */
export const Config: z<Config> = z.object({ maxBytes: z.number().min(1).max(4_194_304).default(524_288) })

const manifest = {
  version: { type: 'integer', const: 1, required: true },
  kind: { type: 'string', enum: ['svg', 'image', 'diagram', 'widget', 'html'], required: true },
  title: { type: 'string', required: true, description: 'Short display title.' },
  source: { type: 'string', required: true, description: 'Workspace-relative .svg, .png, .mmd, .json or .html source.' },
  poster: { type: 'string', required: true, description: 'Same path for SVG/PNG. Otherwise provide an offline poster. Render Mermaid to SVG first.' },
  alt: { type: 'string', required: true, description: 'Text equivalent, including the main takeaway.' },
  sources: { type: 'array', items: { type: 'string' }, required: true, description: 'Source labels or citations, never fetched. Use [] for original work.' },
} as const

const extensions = { svg: '.svg', image: '.png', diagram: '.mmd', widget: '.json', html: '.html' }

function relativeFile(path: string) {
  return path.length <= 512 && !/[:\\\x00-\x1f]/.test(path)
    && path.split('/').every(segment => !!segment.trim() && !segment.startsWith('.') && !segment.endsWith(' '))
}

function decode(data: Buffer) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {
    throw new ToolArgsError(['Save text sources as UTF-8.'])
  }
}

/**
 * Register visual_show. The model receives a receipt, while history retains the displayed bytes.
 * @param ctx - services in the active profile.
 * @param config - per-call byte limit.
 */
export function apply(ctx: Context, config: Config): void {
  if (!Number.isSafeInteger(config.maxBytes)) throw new ToolArgsError(['Use a whole number of bytes for maxBytes.'])
  ctx.tools.register(defineTool({
    name: 'visual_show',
    description: 'Show a finished visual in chat. Write the files in the session workspace first. '
      + 'Use svg for CSS-animated or static SVG, image for PNG, diagram for Mermaid with its rendered SVG, '
      + 'widget for the steps catalog, or html for a standalone sandbox preview. The source and poster are saved in history. Never include secrets.',
    parameters: manifest,
    output: {
      schema: {
        type: 'object', additionalProperties: false,
        properties: {
          ...manifest,
          sourceText: { type: 'string', required: true },
          posterBase64: { type: 'string', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: `Displayed ${value.title}. ${value.alt}` }],
      presentationMeta: (_args, value) => value,
    },
    async execute({ version, kind, title, source, poster, alt, sources }, exec) {
      if (!exec.agent) throw new ToolContextUnavailableError('Showing visuals requires a session.')
      if (!title.trim() || title.length > 160 || !alt.trim() || alt.length > 2000
        || sources.length > 20 || sources.some(s => !s.trim() || s.length > 512)) {
        throw new ToolArgsError(['Provide a concise title, alt text and up to 20 short citations.'])
      }
      const single = kind === 'svg' || kind === 'image'
      if (!relativeFile(source) || !relativeFile(poster) || !source.endsWith(extensions[kind])
        || !/\.(svg|png)$/.test(poster) || (single && source !== poster) || (kind === 'diagram' && !poster.endsWith('.svg'))) {
        throw new ToolArgsError(['Check the file types and use workspace-relative paths. SVG and PNG use their source as the poster.'])
      }
      const { signal } = exec
      const cwd = await ctx.workingDirectory.ensure(exec.agent, signal)
      const root = await ctx.fs.resolve(cwd, { signal })
      let remaining = config.maxBytes
      async function read(path: string) {
        const target = await ctx.fs.resolve(path, { cwd, signal })
        if (!ctx.fs.contains(root, target) || (await ctx.fs.lstat(path, { cwd }, signal))?.type !== 'file'
          || (await ctx.fs.stat(target, signal))?.type !== 'file') {
          throw new ToolArgsError(['Choose an existing regular file inside the workspace.'])
        }
        if (remaining < 1) throw new ToolArgsError(['Reduce the combined source and poster size.'])
        const bytes = await ctx.fs.readBytes(target, signal, remaining)
        if (!bytes.length) throw new ToolArgsError(['Write the visual before showing it.'])
        remaining -= bytes.length
        return Buffer.from(bytes)
      }
      const bytes = await read(poster)
      if (poster.endsWith('.svg')) validateSvg(decode(bytes))
      else validatePng(bytes)
      const sourceText = single ? '' : decode(await read(source))
      if (kind === 'widget') validateWidget(sourceText)
      signal.throwIfAborted()
      return { version, kind, title, source, poster, alt, sources, sourceText, posterBase64: bytes.toString('base64') }
    },
    presentCall: args => ({ card: 'generic', kind: 'read', title: args.title, description: args.source }),
  }))
}
