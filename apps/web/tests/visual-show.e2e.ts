/** Exercise browser enforcement separately from the host's rejection of active posters. */
import { isolatedPreview } from '@deepseek-ai/dsh-client-ui-sidebar-documentpreview/src/client/html/isolated.ts'
import { chromium } from 'playwright'
import { expect, it, onTestFinished } from 'vitest'

async function newPage() {
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  return browser.newPage()
}

it('runs inline HTML only in an opaque frame with requests and navigation blocked', async () => {
  const page = await newPage()
  const requests: string[] = []
  await page.route('**/*', (route) => {
    requests.push(route.request().resourceType())
    return route.abort()
  })
  await page.setContent(`<output></output><iframe sandbox="allow-scripts"></iframe>
    <script>addEventListener('message', event => {
      document.querySelector('output').textContent = event.origin + ' ' + event.data
    })</script>`)
  const blocked = page.waitForEvent('console', {
    predicate: message => message.text().includes("frame-src 'none'"), timeout: 5000,
  })
  const doc = isolatedPreview(`<body><script>
    const url = 'https://example.invalid/preview'
    try { parent.document.body.append('unexpected') } catch { document.body.textContent = 'opaque' }
    const img = new Image()
    img.onerror = async () => {
      try { await fetch(url) } catch { document.body.append(' offline') }
      top.postMessage(document.body.innerText, '*')
      location.href = url
    }
    img.src = url
  </script>`)
  await page.locator('iframe').evaluate((frame: HTMLIFrameElement, html) => { frame.srcdoc = html }, doc)
  await blocked
  await page.getByText('null opaque offline', { exact: true }).waitFor({ timeout: 5000 })
  expect(requests).toEqual([])
})

it('keeps SVG scripts inert when the browser decodes an image for export', async () => {
  const page = await newPage()
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1">
    <rect width="1" height="1" fill="red"/>
    <script>document.querySelector('rect').setAttribute('fill', 'blue')</script>
  </svg>`
  const pixel = await page.evaluate(async (url) => {
    const image = new Image()
    image.src = url
    document.body.append(image)
    await image.decode()
    const context = document.createElement('canvas').getContext('2d')
    if (!context) throw new Error('Canvas is unavailable')
    context.drawImage(image, 0, 0)
    return [...context.getImageData(0, 0, 1, 1).data]
  }, 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64'))
  expect(pixel).toEqual([255, 0, 0, 255])
})
