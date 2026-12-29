/** Session-owned poster and text source. No file reads are needed for a replay. */
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-documentpreview/client'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { PropsLocale, PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots/client'
import { useMemo, useRef, useState } from 'react'
import type { ToolCallViewProps } from '../../contract/slots.ts'
import { dictionaries } from './locales.ts'
import css from './VisualRow.module.css'

type Props = ToolCallViewProps & PropsLocale<'visual'> & PropsRenderSlots<'tool.visual.preview'>
type Step = { title: string; text: string }

function record(data: unknown): data is Record<string, unknown> {
  return data !== null && typeof data === 'object' && !Array.isArray(data)
}

function readSteps(source: string): Step[] | undefined {
  let data: unknown
  try {
    data = JSON.parse(source)
  } catch {
    return undefined
  }
  if (!record(data) || data.widget !== 'steps' || !Array.isArray(data.steps)
    || !data.steps.length || data.steps.length > 12) return undefined
  const steps: Step[] = []
  for (const item of data.steps) {
    if (!record(item) || typeof item.title !== 'string' || typeof item.text !== 'string') return undefined
    steps.push({ title: item.title, text: item.text })
  }
  return steps
}

function snapshot(meta: unknown) {
  if (!record(meta) || meta.version !== 1) return undefined
  const { kind, title, source, poster, alt, sources, sourceText, posterBase64 } = meta
  if (typeof kind !== 'string' || !['svg', 'image', 'widget', 'html', 'diagram'].includes(kind)
    || typeof title !== 'string' || typeof alt !== 'string' || typeof sourceText !== 'string'
    || typeof source !== 'string' || typeof poster !== 'string' || !/\.(png|svg)$/.test(poster)
    || /[:\\\x00-\x1f]/.test(poster) || poster.split('/').some(part => !part || part.startsWith('.'))
    || !Array.isArray(sources) || !sources.every((s): s is string => typeof s === 'string')
    || typeof posterBase64 !== 'string' || posterBase64.length > 5_592_408 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(posterBase64)) return undefined
  const svg = poster.endsWith('.svg')
  const type = svg ? 'svg+xml' : 'png'
  const steps = kind === 'widget' ? readSteps(sourceText) : undefined
  if (kind === 'widget' && !steps) return undefined
  let text = sourceText
  if (kind === 'svg') {
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(posterBase64), c => c.charCodeAt(0)))
    } catch {
      return undefined
    }
  }
  return { kind, title, alt, sources, source, poster, text, steps, svg, url: `data:image/${type};base64,${posterBase64}` }
}

function Steps({ steps, t }: { steps: Step[]; t: Props['t'] }) {
  const [index, set] = useState(0)
  const step = steps[index]
  if (!step) return <span role="alert">{t('failed')}</span>
  return <div className={css.steps}>
    <div aria-live="polite"><strong>{step.title}</strong><p>{step.text}</p></div>
    <div className={css.controls}>
      <button type="button" disabled={!index} onClick={() => set(index - 1)}>{t('previous')}</button>
      <span>{index + 1} / {steps.length}</span>
      <button type="button" disabled={index + 1 === steps.length} onClick={() => set(index + 1)}>{t('next')}</button>
    </div>
  </div>
}

function Card({ visual, t, openFile, renderSlot }: Pick<Props, 't' | 'openFile' | 'renderSlot'> & {
  visual: NonNullable<ReturnType<typeof snapshot>>
}) {
  const ref = useRef<HTMLImageElement>(null)
  const [broken, setBroken] = useState(false)
  const [status, setStatus] = useState<'idle' | 'saving' | 'failed'>('idle')
  const filename = visual.poster.slice(visual.poster.lastIndexOf('/') + 1)
  async function savePng() {
    const img = ref.current
    if (!img) return
    setStatus('saving')
    try {
      await img.decode()
      if (img !== ref.current) return
      const canvas = document.createElement('canvas')
      const scale = Math.min(2, 4096 / Math.max(img.naturalWidth, img.naturalHeight))
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
      const context = canvas.getContext('2d')
      if (!context) {
        setStatus('failed')
        return
      }
      context.drawImage(img, 0, 0, canvas.width, canvas.height)
      const link = document.createElement('a')
      link.download = filename.replace(/\.svg$/, '.png')
      link.href = canvas.toDataURL('image/png')
      link.click()
      setStatus('idle')
    } catch {
      setStatus('failed')
    }
  }
  const { title, alt, steps, sources, poster, text } = visual
  return <figure className={css.card} data-tool="visual_show">
    <figcaption>{title}</figcaption>
    <img ref={ref} className={css.poster} alt={alt} src={visual.url} onError={() => setBroken(true)} />
    {broken && <p role="alert">{t('failed')}</p>}
    {steps && <Steps steps={steps} t={t} />}
    <div className={css.controls}>
      <a download={filename} href={visual.url}>{visual.svg ? t('svg') : t('png')}</a>
      {visual.svg && <button type="button" disabled={status === 'saving' || broken}
        onClick={() => { void savePng() }}>{status === 'saving' ? t('exporting') : t('png')}</button>}
      {renderSlot('tool.visual.preview', {
        openPoster: () => openFile(poster), ...visual.kind === 'html' ? { html: text } : {},
      })}
    </div>
    {status === 'failed' && <p role="alert">{t('exportFailed')}</p>}
    <details>
      <summary>{t('source')} · {visual.source}</summary>
      {visual.kind === 'image' ? <img className={css.poster} alt={alt} src={visual.url} /> : <pre>{text}</pre>}
    </details>
    {sources.length > 0 && <ul>{sources.map((item, index) => <li key={index}>{item}</li>)}</ul>}
  </figure>
}

/**
 * Show the persisted image independently of sidebar and workspace availability.
 * @param props - keyed tool call phase and committed result.
 * @returns the card or a localized status.
 */
export function VisualRow(props: Props) {
  const meta = props.phase === 'result' && !props.block.isError ? props.block.meta : undefined
  const visual = useMemo(() => snapshot(meta), [meta])
  if (props.phase !== 'result') return <span role="status">{props.t('preparing')}</span>
  if (!visual) return <span role="alert">{props.t('failed')} {props.block.content.map(c => c.type === 'text' ? c.text : '').join(' ')}</span>
  return <Card key={props.callId} visual={visual} t={props.t} openFile={props.openFile} renderSlot={props.renderSlot} />
}

/** The optional preview seat can disappear without removing the chat card. */
export const visualToolview = {
  name: 'visual-toolview',
  inject: ['slots', 'locale'],
  apply(ctx: Context): void {
    ctx.effect(() => ctx.locale.register('visual', dictionaries))
    ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
      name: 'tool.call.toolview', key: 'visual_show', locale: 'visual',
      children: { 'tool.visual.preview': { kind: 'single', scope: 'session' } },
    }, VisualRow))
  },
}
