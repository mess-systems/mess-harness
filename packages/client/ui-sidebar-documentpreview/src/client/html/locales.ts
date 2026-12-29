/** Locale-owned HTML implementation name and iframe status text. */
export const zh = {
  preview: '预览当前文件',
  html: '预览 HTML',
  run: '在隔离环境中运行 HTML',
  close: '关闭 HTML',
  title: 'HTML',
  frame: 'HTML 文档预览',
  loading: '文档渲染中...',
  failed: '无法预览这份 HTML 文档',
} satisfies Record<string, string>

/** HTML renderer dictionary keys. */
export type HtmlPreviewKey = keyof typeof zh

/** English dictionary with the same keys as the Chinese dictionary. */
export const en = {
  preview: 'Preview current file',
  html: 'Preview HTML',
  run: 'Run isolated HTML',
  close: 'Close HTML',
  title: 'HTML',
  frame: 'HTML document preview',
  loading: 'Rendering document...',
  failed: 'This HTML document could not be previewed.',
} satisfies Record<HtmlPreviewKey, string>

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** HTML preview selection and status text. */
    documentHtml: HtmlPreviewKey
  }
}

/** Japanese copy, checked against the English keys. */
export const ja = {
  preview: '現在のファイルをプレビュー',
  html: 'HTML をプレビュー',
  run: '隔離して HTML を実行',
  close: 'HTML を閉じる',
  'title': 'HTML',
  'frame': 'HTMLドキュメントのプレビュー',
  'loading': 'ドキュメントをレンダリング中...',
  'failed': 'このHTMLドキュメントをプレビューできませんでした。',
} satisfies Record<keyof typeof en, string>

/** Spanish dictionary, checked against the English keys. */
export const es = {
  preview: 'Ver archivo actual',
  html: 'Ver HTML',
  run: 'Ejecutar HTML aislado',
  close: 'Cerrar HTML',
  title: 'HTML',
  frame: 'Vista previa del documento HTML',
  loading: 'Representando documento...',
  failed: 'No se pudo obtener una vista previa de este documento HTML.',
} satisfies Record<keyof typeof en, string>

/** French dictionary, checked against the English keys. */
export const fr = {
  preview: 'Aperçu du fichier actuel',
  html: 'Aperçu HTML',
  run: 'Exécuter le HTML isolé',
  close: 'Fermer le HTML',
  title: 'HTML',
  frame: 'Aperçu du document HTML',
  loading: 'Rendu du document...',
  failed: "Ce document HTML n'a pas pu être prévisualisé.",
} satisfies Record<keyof typeof en, string>

/** German dictionary, checked against the English keys. */
export const de = {
  preview: 'Aktuelle Datei anzeigen',
  html: 'HTML-Vorschau',
  run: 'HTML isoliert ausführen',
  close: 'HTML schließen',
  title: 'HTML',
  frame: 'Vorschau des HTML-Dokuments',
  loading: 'Dokument wird gerendert...',
  failed: 'Dieses HTML-Dokument konnte nicht in der Vorschau angezeigt werden.',
} satisfies Record<keyof typeof en, string>

/** Russian dictionary, checked against the English keys. */
export const ru = {
  preview: 'Открыть текущий файл',
  html: 'Просмотр HTML',
  run: 'Запустить HTML изолированно',
  close: 'Закрыть HTML',
  title: 'HTML',
  frame: 'Предпросмотр HTML-документа',
  loading: 'Отрисовка документа…',
  failed: 'Не удалось открыть предпросмотр этого HTML-документа.',
} satisfies Record<keyof typeof en, string>

/** Portuguese dictionary, checked against the English keys. */
export const pt = {
  preview: 'Visualizar arquivo atual',
  html: 'Visualizar HTML',
  run: 'Executar HTML isolado',
  close: 'Fechar HTML',
  title: 'HTML',
  frame: 'Pré-visualização do documento HTML',
  loading: 'Renderizando documento...',
  failed: 'Este documento HTML não pôde ser visualizado.',
} satisfies Record<keyof typeof en, string>
