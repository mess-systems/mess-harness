/** Validate untrusted workspace documents before retaining them in a session. */
import { DOMParser } from '@xmldom/xmldom'
import { Ajv } from 'ajv'
import { ToolArgsError } from '@deepseek-ai/dsh-tools'

const steps = new Ajv({ ownProperties: true }).compile({
  type: 'object', additionalProperties: false, required: ['widget', 'steps'],
  properties: {
    widget: { const: 'steps' },
    steps: {
      type: 'array', minItems: 1, maxItems: 12,
      items: {
        type: 'object', additionalProperties: false, required: ['title', 'text'],
        properties: {
          title: { type: 'string', pattern: '\\S', maxLength: 100 },
          text: { type: 'string', pattern: '\\S', maxLength: 600 },
        },
      },
    },
  },
})

/**
 * Validate the only catalog entry. A step contains text, never markup or a URL to load.
 * @param source - decoded widget file.
 */
export function validateWidget(source: string): void {
  const invalid = () => new ToolArgsError(['Use a steps widget with 1–12 title and text pairs.'])
  let data: unknown
  try {
    data = JSON.parse(source)
  } catch {
    throw invalid()
  }
  if (!steps(data)) throw invalid()
}

const namespace = 'http://www.w3.org/2000/svg'
const invalidSvg = () => new ToolArgsError(['Use a self-contained SVG with a viewBox, CSS animation only and no links or scripts.'])

function checkStyle(css: string): void {
  const local = css.replace(/url\(\s*(['"]?)#[\w:.-]+\1\s*\)/gi, '')
  if (/url\s*\(|@import|@font-face|image-set\s*\(|\\|\/\*/i.test(local)) throw invalidSvg()
}

/**
 * Admit inert standalone SVG, including local marker, clip and paint references.
 * @param source - UTF-8 SVG text.
 */
export function validateSvg(source: string): void {
  if (/<!DOCTYPE|<!ENTITY|<\?(?!xml\s)/i.test(source)) throw invalidSvg()
  const reject = () => { throw invalidSvg() }
  const document = new DOMParser({ errorHandler: { warning: reject, error: reject, fatalError: reject } })
    .parseFromString(source, 'image/svg+xml')
  const root = document.documentElement
  const view = root?.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number)
  if (root?.localName !== 'svg' || view?.length !== 4
    || !view.every((n, index) => Number.isFinite(n) && (index < 2 || n > 0))) reject()
  for (const node of Array.from(document.getElementsByTagName('*'))) {
    if (node.namespaceURI !== namespace
      || /^(script|foreignObject|a|image|iframe|set|discard|animate.*|handler|audio|video|feImage)$/i.test(node.localName)) reject()
    if (node.localName === 'style') checkStyle(node.textContent ?? '')
    for (const attr of Array.from(node.attributes)) {
      if (/^(on.*|src|base)$/i.test(attr.localName) || (attr.localName === 'href' && !/^#[\w:.-]+$/.test(attr.value))) reject()
      checkStyle(attr.value)
    }
  }
}

/**
 * Reject mislabeled and oversized raster canvases before the browser decodes them.
 * @param bytes - bounded PNG file.
 */
export function validatePng(bytes: Buffer): void {
  const dimension = (offset: number) => bytes.readUInt32BE(offset)
  if (bytes.length < 45 || bytes.toString('hex', 0, 16) !== '89504e470d0a1a0a0000000d49484452'
    || !dimension(16) || !dimension(20) || dimension(16) * dimension(20) > 16_777_216
    || bytes.toString('hex', bytes.length - 12) !== '0000000049454e44ae426082') {
    throw new ToolArgsError(['Use a PNG poster of at most 16 megapixels.'])
  }
}
