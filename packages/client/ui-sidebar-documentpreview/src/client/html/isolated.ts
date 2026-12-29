/** Opaque, offline HTML for chat previews. */
import { createHtmlDocument } from './bootstrap.ts'

const restrictions = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; script-src 'unsafe-inline'; "
  + "connect-src 'none'; worker-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'"
const policy = `<meta http-equiv="Content-Security-Policy" content="${restrictions}"><meta name="referrer" content="no-referrer">`

/**
 * An outer opaque frame constrains navigation of the inner srcdoc as well as subresource loads.
 * The interactive sidebar bootstrap has no file resolver, local assets or parent APIs here.
 * @param source - saved HTML, never a URL.
 * @returns a complete isolated preview document.
 */
export function isolatedPreview(source: string): string {
  const html = createHtmlDocument({ data: new TextEncoder().encode(source), assets: [] })
  const inner = (policy + html).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
  return `<!doctype html>${policy}<style>*{margin:0;border:0}iframe{width:100%;height:100vh}</style>`
    + `<iframe sandbox="allow-scripts" srcdoc="${inner}"></iframe>`
}
