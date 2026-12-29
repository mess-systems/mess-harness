/** Optional sidebar actions. The workspace preview only receives the poster path. */
import { useMemo, useState } from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { createBasicHtmlDocument } from './basic-document.ts'
import { isolatedPreview } from './isolated.ts'
import type {} from '../index.ts'

type Props = PropsRuntime<'tool.visual.preview'> & PropsLocale<'documentHtml'>

/**
 * Use the static sidebar mode first. Scripts require an explicit action on this card.
 * @param props - snapshot source and existing session file opener.
 * @returns optional controls and an opaque HTML frame.
 */
export function VisualPreview({ html, openPoster, t }: Props) {
  const [mode, setMode] = useState<'poster' | 'basic' | 'interactive'>('poster')
  const srcDoc = useMemo(() => {
    if (mode === 'poster' || !html) return undefined
    if (mode === 'interactive') return isolatedPreview(html)
    return createBasicHtmlDocument(new TextEncoder().encode(html))
  }, [html, mode])
  return <>
    <button type="button" onClick={openPoster}>{t('preview')}</button>
    {html && <>
      {mode === 'poster' && <button type="button" onClick={() => setMode('basic')}>{t('html')}</button>}
      {mode === 'basic' && <button type="button" onClick={() => setMode('interactive')}>{t('run')}</button>}
      {mode !== 'poster' && <button type="button" onClick={() => setMode('poster')}>{t('close')}</button>}
      {srcDoc && <iframe key={mode} title={t('html')} referrerPolicy="no-referrer"
        sandbox={mode === 'interactive' ? 'allow-scripts' : ''} srcDoc={srcDoc} />}
    </>}
  </>
}
