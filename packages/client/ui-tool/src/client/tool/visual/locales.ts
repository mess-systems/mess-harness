/** Text shared by the visual card and the optional document preview. */
declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Offline visuals. */
    visual: keyof typeof en
  }
}

const en = {
  preparing: 'Preparing visual…',
  failed: 'Visual unavailable',
  source: 'View source',
  png: 'Download PNG',
  svg: 'Download SVG',
  previous: 'Previous',
  next: 'Next',
  exporting: 'Exporting…',
  exportFailed: 'Could not export the image.',
}

const zh = {
  preparing: '正在准备图示…',
  failed: '图示不可用',
  source: '查看源文件',
  png: '下载 PNG',
  svg: '下载 SVG',
  previous: '上一步',
  next: '下一步',
  exporting: '正在导出…',
  exportFailed: '无法导出图像。',
} satisfies Record<keyof typeof en, string>

const de = {
  preparing: 'Grafik wird vorbereitet…',
  failed: 'Grafik nicht verfügbar',
  source: 'Quelle ansehen',
  png: 'PNG herunterladen',
  svg: 'SVG herunterladen',
  previous: 'Zurück',
  next: 'Weiter',
  exporting: 'Export läuft…',
  exportFailed: 'Bildexport fehlgeschlagen.',
} satisfies Record<keyof typeof en, string>

const es = {
  preparing: 'Preparando imagen…',
  failed: 'Imagen no disponible',
  source: 'Ver fuente',
  png: 'Descargar PNG',
  svg: 'Descargar SVG',
  previous: 'Anterior',
  next: 'Siguiente',
  exporting: 'Exportando…',
  exportFailed: 'No se pudo exportar la imagen.',
} satisfies Record<keyof typeof en, string>

const fr = {
  preparing: 'Préparation du visuel…',
  failed: 'Visuel indisponible',
  source: 'Voir la source',
  png: 'Télécharger le PNG',
  svg: 'Télécharger le SVG',
  previous: 'Précédent',
  next: 'Suivant',
  exporting: 'Export en cours…',
  exportFailed: 'Échec de l’export de l’image.',
} satisfies Record<keyof typeof en, string>

const ja = {
  preparing: '図を準備中…',
  failed: '図を表示できません',
  source: 'ソースを表示',
  png: 'PNG をダウンロード',
  svg: 'SVG をダウンロード',
  previous: '前へ',
  next: '次へ',
  exporting: 'エクスポート中…',
  exportFailed: '画像を書き出せませんでした。',
} satisfies Record<keyof typeof en, string>

const pt = {
  preparing: 'Preparando imagem…',
  failed: 'Imagem indisponível',
  source: 'Ver fonte',
  png: 'Baixar PNG',
  svg: 'Baixar SVG',
  previous: 'Anterior',
  next: 'Próximo',
  exporting: 'Exportando…',
  exportFailed: 'Não foi possível exportar a imagem.',
} satisfies Record<keyof typeof en, string>

const ru = {
  preparing: 'Подготовка иллюстрации…',
  failed: 'Иллюстрация недоступна',
  source: 'Показать исходник',
  png: 'Скачать PNG',
  svg: 'Скачать SVG',
  previous: 'Назад',
  next: 'Далее',
  exporting: 'Экспорт…',
  exportFailed: 'Не удалось экспортировать изображение.',
} satisfies Record<keyof typeof en, string>

/** All shipped languages for visual_show. */
export const dictionaries = { en, zh, de, es, fr, ja, pt, ru }
