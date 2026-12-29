/** Offline authoring helper. Run from the locked workspace with node --import tsx. */
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { resolve, dirname, basename } from 'node:path'
import { validateSvg } from '../../packages/deliverables/tool-visual-show/src/validate.ts'

const web = createRequire(new URL('../../apps/web/package.json', import.meta.url))
const require = createRequire(import.meta.url)
const { chromium } = web('playwright')
assert.equal(web('playwright/package.json').version, '1.61.1')
assert.equal(require('mermaid/package.json').version, '11.17.2')
const mermaid = resolve(dirname(require.resolve('mermaid/package.json')), 'dist/mermaid.min.js')
const inputs = process.argv.slice(2)
const folder = resolve('.dsh-build/visual-exports')
await mkdir(folder, { recursive: true })
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
const external = []
try {
  const context = await browser.newContext({ offline: true, serviceWorkers: 'block', reducedMotion: 'reduce' })
  await context.route('**/*', route => {
    external.push(route.request().resourceType())
    return route.abort()
  })
  for (const input of inputs.length ? inputs : ['branches.svg', 'exports.mmd'].map(f => resolve(import.meta.dirname, f))) {
    assert.match(input, /\.(svg|mmd)$/)
    const text = await readFile(input, 'utf8')
    assert(Buffer.byteLength(text) <= 524288)
    let svg = text
    if (input.endsWith('.mmd')) {
      assert(!/^\s*(?:---|%%\{|click\s)/im.test(text), 'Use a plain diagram without directives or actions.')
      const page = await context.newPage()
      await page.addScriptTag({ path: mermaid })
      svg = await page.evaluate(async source => {
        window.mermaid.initialize({
          startOnLoad: false, securityLevel: 'strict', htmlLabels: false, deterministicIds: true,
          deterministicIDSeed: 'visual', theme: 'base', fontFamily: 'system-ui, sans-serif',
          flowchart: { htmlLabels: false, useMaxWidth: false, diagramPadding: 32, curve: 'basis' },
          themeVariables: { primaryColor: '#FAF9F6', primaryTextColor: '#111418', primaryBorderColor: '#59636E', lineColor: '#59636E', fontSize: '19px' },
        })
        const { svg } = await window.mermaid.render('figure', source)
        const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
        const root = doc.documentElement
        const style = doc.createElementNS(root.namespaceURI, 'style')
        style.textContent = `
          #figure { background: #FAF9F6; color-scheme: light dark; }
          #figure .node rect { rx: 8px; stroke-width: 1.5px; }
          #figure .node:nth-child(3) rect { stroke: #B5341A; stroke-width: 3px; }
          @media (prefers-color-scheme:dark) {
            #figure { background: #111418; }
            #figure .node rect { fill: #1A1E24; stroke: #9AA4AF; }
            #figure .node:nth-child(3) rect { stroke: #FF7A5C; }
            #figure .node text, #figure .label text, #figure tspan { fill: #FAF9F6 !important; }
            #figure .flowchart-link { stroke: #9AA4AF; }
            #figure .marker { fill: #9AA4AF; stroke: #9AA4AF; }
          }`
        root.append(style)
        return new XMLSerializer().serializeToString(root)
      }, text)
      await page.close()
      svg += '\n'
    }
    validateSvg(svg)
    assert(Buffer.byteLength(svg) + (input.endsWith('.mmd') ? Buffer.byteLength(text) : 0) <= 524288)
    const url = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64')
    const stem = basename(input).replace(/\.(mmd|svg)$/, '')
    for (const colorScheme of ['light', 'dark']) {
      const page = await context.newPage()
      await page.emulateMedia({ colorScheme })
      await page.setContent(`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">`)
      const png = await page.evaluate(async url => {
        const xml = new TextDecoder().decode(Uint8Array.from(atob(url.split(',')[1]), c => c.charCodeAt(0)))
        const doc = new DOMParser().parseFromString(xml, 'image/svg+xml')
        if (doc.querySelector('parsererror')) throw Error('Invalid XML')
        const root = document.importNode(doc.documentElement, true)
        document.body.append(root)
        await document.fonts.ready
        const area = root.getBoundingClientRect()
        const elements = root.querySelectorAll('text,path,rect,circle,line,polygon,polyline,ellipse,use')
        for (const el of elements) {
          if (el.closest('defs,marker,clipPath,mask,symbol')) continue
          const box = el.getBoundingClientRect()
          if (box.left < area.left - 0.5 || box.right > area.right + 0.5 || box.top < area.top - 0.5 || box.bottom > area.bottom + 0.5) {
            throw Error('Out of bounds: ' + el.localName + ' ' + el.textContent)
          }
        }
        const image = new Image()
        image.src = url
        await image.decode()
        const canvas = document.createElement('canvas')
        const scale = Math.min(2, 4096 / Math.max(image.naturalWidth, image.naturalHeight))
        canvas.width = Math.round(scale * image.naturalWidth)
        canvas.height = Math.round(scale * image.naturalHeight)
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
        return canvas.toDataURL('image/png').split(',')[1]
      }, url)
      await writeFile(resolve(folder, stem + '-' + colorScheme + '.png'), Buffer.from(png, 'base64'))
      await page.close()
    }
    assert.equal(external.length, 0, 'External resources are forbidden')
    if (input.endsWith('.mmd')) await writeFile(input.replace(/\.mmd$/, '.svg'), svg)
    console.log(stem, Buffer.byteLength(svg), 'bytes, valid XML, offline, bounds OK, light and dark PNGs exported')
  }
} finally {
  await browser.close()
}
