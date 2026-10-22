/**
 * Імпорт пісень із файлів. Акорд ставиться над тією буквою, над якою його
 * видно на сторінці (докладно — у visualLayout.ts): у PDF координати кожного
 * символу є у самому файлі, на знімку їх дає розпізнавання, у Word вони
 * рахуються за ширинами шрифту документа. Лише в простому тексті шрифту
 * немає — там акорд стає за номером символу, як у моноширинному чарті.
 */

import { readImage } from './image'
import type { OcrProgress } from './image'
import { readDocxRows } from './docxLayout'
import { alignRows } from './visualLayout'
import type { Glyph, PageRow } from './visualLayout'

export type ImportKind = 'txt' | 'pdf' | 'docx' | 'image'

export interface ImportedFile {
  /** Текст «як в оригіналі»: акорди рядком над словами */
  text: string
  /**
   * Акорди, вже вбудовані в текст над своїми буквами, — коли файл дає знати,
   * де що стоїть на сторінці. Тоді секції будуються саме з нього.
   */
  chordPro?: string
  /** Назва, вгадана з імені файлу */
  title: string
  kind: ImportKind
  pages: number
}

const TEXT_EXT = ['txt', 'text', 'chopro', 'cho', 'crd', 'pro', 'onsong', 'md', 'chordpro']
const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp']

export function extOf(name: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(name.trim())
  return m ? m[1].toLowerCase() : ''
}

export function titleFromFileName(name: string): string {
  return name
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

/** Чи вміємо ми читати такий файл */
export function isSupported(name: string): boolean {
  const e = extOf(name)
  return e === 'pdf' || e === 'docx' || TEXT_EXT.includes(e) || IMAGE_EXT.includes(e)
}

/* ── PDF ──────────────────────────────────────────────────────────── */

interface Frag {
  x: number
  y: number
  str: string
  w: number
  /** Кегль шрифту — потрібен, щоб не міряти сторінку заголовками */
  size: number
  /** Ширини символів шрифту цього фрагмента, у тисячних кегля */
  widths: Map<string, number> | null
  /** Піднятий суфікс акорду, приклеєний до рядка під ним */
  glued?: boolean
  /** Точні межі символів — коли їх знято з малювання сторінки */
  glyphs?: Glyph[]
}

/**
 * Суфікси акордів у чартах друкують верхнім індексом: дрібніше і вище рядка.
 * Через це вони потрапляють в окремий рядок, і акорд «розривається»
 * на Ab унизу та sus4 над ним. Такі шматки треба приклеїти назад.
 */
const CHORD_SUFFIX = /^(?:sus|maj|add|dim|aug|min|m|o|°|\+|-|#|b|\d)[\w\d#b+°-]{0,4}$/i

function isSuperscript(f: Frag, bodySize: number): boolean {
  // Поріг близький до основного кегля: у частині чартів індекс лише трохи
  // дрібніший. Від хибних спрацювань боронить сам вигляд суфікса й довжина.
  return f.size < bodySize * 0.96 && f.str.trim().length <= 5 && CHORD_SUFFIX.test(f.str.trim())
}

interface Column { min: number; max: number }

function median(nums: number[]): number {
  if (nums.length === 0) return 0
  const s = [...nums].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]
}

/** Найпоширеніший кегль — це кегль основного тексту пісні */
function mainFontSize(frags: Frag[]): number {
  const tally = new Map<number, number>()
  for (const f of frags) {
    const k = Math.round(f.size)
    tally.set(k, (tally.get(k) ?? 0) + f.str.length)
  }
  let best = 0
  let bestCount = -1
  for (const [size, count] of tally) if (count > bestCount) { best = size; bestCount = count }
  return best
}

/**
 * Шукає колонки: вертикальні смуги, крізь які не проходить жоден фрагмент
 * основного тексту. Чарти часто верстають у дві колонки, і без цього кроку
 * рядок лівої колонки зшивається з рядком правої.
 */
function detectColumns(frags: Frag[], bodySize: number): Column[] {
  const MIN_GAP = 22
  // Дивимось лише на основний текст: рядок копірайту внизу сторінки набраний
  // дрібним кеглем на всю ширину і сам по собі зшиває колонки в одну смугу.
  const body = frags.filter((f) => f.str.trim() && Math.abs(f.size - bodySize) <= bodySize * 0.25)
  if (body.length < 8) return []

  const spans = body.map((f) => [f.x, f.x + f.w] as [number, number]).sort((a, b) => a[0] - b[0])
  const merged: [number, number][] = []
  for (const span of spans) {
    const last = merged[merged.length - 1]
    if (last && span[0] <= last[1] + 1) last[1] = Math.max(last[1], span[1])
    else merged.push([...span])
  }

  const cols: Column[] = []
  let start = merged[0][0]
  for (let i = 1; i < merged.length; i++) {
    if (merged[i][0] - merged[i - 1][1] >= MIN_GAP) {
      cols.push({ min: start, max: merged[i - 1][1] })
      start = merged[i][0]
    }
  }
  cols.push({ min: start, max: merged[merged.length - 1][1] })

  // Колонка має бути змістовною, інакше це просто відступ усередині рядка
  const enough = cols.filter(
    (c) => body.filter((f) => f.x + f.w / 2 >= c.min && f.x + f.w / 2 <= c.max).length >= body.length * 0.15,
  )
  return enough.length >= 2 && enough.length <= 3 ? enough : []
}

/** Складає рядок, повертаючи кожен фрагмент у його колонку */
function fragsToLine(frags: Frag[], minX: number, charW: number, bodySize = 0): string {
  let out = ''
  for (const f of [...frags].sort((a, b) => a.x - b.x)) {
    const col = Math.max(0, Math.round((f.x - minX) / charW))
    // Надрядковий суфікс — частина акорду, тому приклеюємо без пробілу
    if (((bodySize && isSuperscript(f, bodySize)) || f.glued) && out && !/\s$/.test(out)) {
      out += f.str
      continue
    }
    if (col > out.length) out = out.padEnd(col, ' ')
    else if (out.length && !/\s$/.test(out) && !/^\s/.test(f.str)) out += ' '
    out += f.str
  }
  return out.replace(/\s+$/, '')
}

/**
 * Межі кожного символу фрагмента. Ширини беремо з самого шрифту PDF. Якщо
 * фрагмент ширший за суму своїх символів, різниця майже завжди сидить на
 * пробілах: так PDF розсуває акорди в рядку («Eb Db/F Eb/G» — одним
 * шматком із відступами між акордами). Розтягнути весь шматок рівномірно
 * означало б посунути кожен акорд на пів букви.
 */
function fragGlyphs(f: Frag): Glyph[] {
  if (f.glyphs) return f.glyphs
  const chars = [...f.str]
  if (!chars.length) return []
  const known = chars.map((ch) => f.widths?.get(ch))
  const found = known.filter((w): w is number => w !== undefined && w > 0)
  const fallback = found.length ? found.reduce((a, b) => a + b, 0) / found.length : 500
  const own = known.map((w) => ((w !== undefined && w > 0 ? w : fallback) * f.size) / 1000)
  const natural = own.reduce((a, b) => a + b, 0)
  const spaces = chars.filter((ch) => ch === ' ').length
  const extra = f.w - natural
  // Розсув на пробілах — коли він помітний і є куди його покласти
  const onSpaces = spaces > 0 && natural > 0 && Math.abs(extra) > natural * 0.02 && extra > 0
  const scale = !onSpaces && natural > 0 ? f.w / natural : 1
  const glyphs: Glyph[] = []
  let x = f.x
  chars.forEach((ch, i) => {
    const w = own[i] * scale + (onSpaces && ch === ' ' ? extra / spaces : 0)
    glyphs.push({ ch, left: x, right: x + w })
    x += w
  })
  return glyphs
}

/** Символи рядка зліва направо; між рознесеними фрагментами — пробіл */
function rowGlyphs(frags: Frag[], bodySize: number): Glyph[] {
  const out: Glyph[] = []
  for (const f of [...frags].sort((a, b) => a.x - b.x)) {
    const glyphs = fragGlyphs(f)
    if (!glyphs.length) continue
    const last = out[out.length - 1]
    if (last && glyphs[0].left - last.right > bodySize * 0.15 && last.ch.trim() && glyphs[0].ch.trim()) {
      out.push({ ch: ' ', left: last.right, right: glyphs[0].left })
    }
    out.push(...glyphs)
  }
  return out
}

/** Один стовпець тексту: групуємо фрагменти в рядки за висотою */
function columnToLines(frags: Frag[], bodySize: number): PageRow[] {
  if (frags.length === 0) return []

  // Шкалу міряємо по основному тексту, інакше заголовок спотворює колонки
  const scaleFrags = frags.filter(
    (f) => f.str.trim().length > 1 && Math.abs(f.size - bodySize) <= 1.5,
  )
  const charW =
    median((scaleFrags.length ? scaleFrags : frags)
      .filter((f) => f.str.trim().length > 1)
      .map((f) => f.w / f.str.length)
      .filter((w) => w > 0.5)) || bodySize * 0.5

  const minX = Math.min(...frags.map((f) => f.x))
  // Чарти верстають щільно: рядок акордів буває всього за 4-5pt над текстом,
  // тож допуск має бути помітно меншим, інакше два рядки зіллються в один.
  const tolerance = Math.max(1.5, bodySize * 0.22)

  // Спершу будуємо рядки з основного тексту, потім розкидаємо надрядкові
  // суфікси по найближчих рядках — інакше кожен з них став би окремим рядком.
  const main = [...frags].filter((f) => !isSuperscript(f, bodySize)).sort((a, b) => b.y - a.y)
  const supers = frags.filter((f) => isSuperscript(f, bodySize))

  const rows: { y: number; frags: Frag[] }[] = []
  for (const f of main) {
    const row = rows.find((r) => Math.abs(r.y - f.y) <= tolerance)
    if (row) row.frags.push(f)
    else rows.push({ y: f.y, frags: [f] })
  }

  for (const f of supers) {
    // Верхній індекс сидить трохи вище свого рядка — беремо найближчий знизу
    let best: { y: number; frags: Frag[] } | null = null
    let bestDist = Infinity
    for (const row of rows) {
      const dist = f.y - row.y
      if (dist < -tolerance || dist > bodySize * 0.7) continue
      if (Math.abs(dist) < bestDist) { bestDist = Math.abs(dist); best = row }
    }
    if (best) best.frags.push(f)
    else rows.push({ y: f.y, frags: [f] })
  }
  rows.sort((a, b) => b.y - a.y)

  // Суфікси тим самим кеглем, лише підняті над рядком (Ab^sus4, G^o7), не
  // впізнати за розміром — зате їх видно за тим, що весь рядок складається
  // з суфіксів і висить впритул над рядком акордів. Приклеюємо до нього.
  for (let i = rows.length - 2; i >= 0; i--) {
    const row = rows[i]
    const below = rows[i + 1]
    const lift = row.y - below.y
    const onlySuffixes = row.frags.every((f) => !f.str.trim() || CHORD_SUFFIX.test(f.str.trim()))
    if (onlySuffixes && lift > 0 && lift < bodySize * 0.8) {
      below.frags.push(...row.frags.map((f) => ({ ...f, glued: true })))
      rows.splice(i, 1)
    }
  }

  const gaps = rows.slice(1).map((r, i) => rows[i].y - r.y).filter((g) => g > 0)
  const lineH = median(gaps) || bodySize * 1.2

  const lines: PageRow[] = []
  rows.forEach((row, i) => {
    if (i > 0 && rows[i - 1].y - row.y > lineH * 1.6) lines.push({ line: '', glyphs: [] })
    lines.push({ line: fragsToLine(row.frags, minX, charW, bodySize), glyphs: rowGlyphs(row.frags, bodySize) })
  })
  return lines
}

interface PdfFont {
  loadedName?: string
  widths?: Record<string, number>
  toUnicode?: { _map?: (string | null | undefined)[]; firstChar?: number; lastChar?: number }
  /** Код символу → символ у шрифті, яким його малює pdf.js */
  toFontChar?: Record<string, number>
}

let measurer: CanvasRenderingContext2D | null | undefined

/**
 * Ширина символу, якої PDF не вказав: тоді вона береться з програми
 * вбудованого шрифту. pdf.js підключає цей шрифт у браузері, тож міряємо
 * прямо ним — у тисячних кегля, як і решта ширин.
 */
function measureGlyph(font: PdfFont, code: number): number | undefined {
  const fontChar = font.toFontChar?.[code]
  if (fontChar === undefined || !font.loadedName) return undefined
  if (measurer === undefined) measurer = document.createElement('canvas').getContext('2d')
  if (!measurer) return undefined
  measurer.font = `1000px "${font.loadedName}"`
  const width = measurer.measureText(String.fromCodePoint(fontChar)).width
  return width > 0 ? width : undefined
}

/** Ширини символів шрифту PDF за юнікодом — так, як їх знає сам файл */
function unicodeWidths(font: PdfFont | null): Map<string, number> | null {
  if (!font?.widths) return null
  const widths = font.widths
  const out = new Map<string, number>()
  const map = font.toUnicode?._map
  if (map) {
    map.forEach((uni, code) => {
      if (!uni || [...uni].length !== 1 || out.has(uni)) return
      const w = widths[code] ?? measureGlyph(font, code)
      if (w !== undefined) out.set(uni, w)
    })
  } else {
    // Тотожна таблиця: код символу і є юнікод
    for (const [code, w] of Object.entries(widths)) out.set(String.fromCodePoint(Number(code)), w)
  }
  return out.size ? out : null
}

/**
 * Найточніше джерело: саме малювання сторінки. pdf.js малює кожну букву
 * окремим fillText — записуємо, де саме. Склеєний текст сторінки цього не
 * дає: PraiseCharts пише рядок акордів одним шматком із нерівними
 * відступами, і всередині шматка справжні позиції губляться.
 * Повертає null, якщо шрифт малюється контурами, а не буквами.
 */
async function recordGlyphs(
  page: { getViewport(p: { scale: number }): { width: number; height: number }; render(p: object): { promise: Promise<void> }; commonObjs: { has(id: string): boolean; get(id: string): unknown } },
): Promise<Frag[] | null> {
  const viewport = page.getViewport({ scale: 1 })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  // Символ шрифту → юнікод, окремо для кожного шрифту сторінки
  const decoders = new Map<string, Map<number, string>>()
  const decoderOf = (name: string) => {
    if (!decoders.has(name)) {
      const map = new Map<number, string>()
      let font: PdfFont | null = null
      try { font = page.commonObjs.has(name) ? page.commonObjs.get(name) as PdfFont : null } catch { font = null }
      const uni = font?.toUnicode?._map
      for (const [code, fc] of Object.entries(font?.toFontChar ?? {})) {
        const u = uni?.[Number(code)]
        if (u && !map.has(fc)) map.set(fc, u)
      }
      decoders.set(name, map)
    }
    return decoders.get(name)!
  }

  interface Drawn { ch: string; x: number; y: number; w: number; size: number }
  const drawn: Drawn[] = []
  const fillText = ctx.fillText.bind(ctx)
  ctx.fillText = (text: string, x: number, y: number, maxWidth?: number) => {
    const m = ctx.getTransform()
    const at = m.transformPoint({ x, y })
    const scale = Math.hypot(m.a, m.b)
    const family = /px\s+"?([^",]+)/.exec(ctx.font)?.[1]?.trim() ?? ''
    const code = text.codePointAt(0) ?? 0
    const ch = decoderOf(family).get(code) ?? (code < 0xe000 || code > 0xf8ff ? text : '')
    if (ch) {
      drawn.push({
        ch, x: at.x, y: -at.y,
        w: ctx.measureText(text).width * scale,
        size: (parseFloat(/([\d.]+)px/.exec(ctx.font)?.[1] ?? '16') || 16) * scale,
      })
    }
    fillText(text, x, y, maxWidth)
  }
  // Друк — без requestAnimationFrame, тож малює й у фоновій вкладці
  await page.render({ canvas, canvasContext: ctx, viewport, intent: 'print' }).promise
  if (!drawn.length) return null

  // Букви, що йдуть впритул на одній висоті й одним кеглем, — один фрагмент
  const frags: Frag[] = []
  let cur: Frag | null = null
  for (const d of drawn) {
    const last = cur?.glyphs?.[cur.glyphs.length - 1]
    const joins = cur && last && Math.abs(cur.y - d.y) < d.size * 0.1 && Math.abs(cur.size - d.size) < 0.2 &&
      d.x >= last.left - 0.5 && d.x - last.right < d.size * 0.15
    if (!joins || !cur) {
      cur = { x: d.x, y: d.y, str: '', w: 0, size: d.size, widths: null, glyphs: [] }
      frags.push(cur)
    }
    cur.glyphs!.push({ ch: d.ch, left: d.x, right: d.x + d.w })
    cur.str += d.ch
    cur.w = d.x + d.w - cur.x
  }
  return frags
}

async function readPdf(file: File): Promise<{ text: string; chordPro: string; pages: number; title: string }> {
  const pdfjs = await import('pdfjs-dist')
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

  const data = await file.arrayBuffer()
  // fontExtraProperties — щоб отримати ширини символів кожного шрифту
  const doc = await pdfjs.getDocument({ data, fontExtraProperties: true }).promise
  const pageRows: PageRow[][] = []
  let title = ''

  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n)
    const content = await page.getTextContent()
    // Шрифти сторінки потрапляють у commonObjs, коли розібрано її вміст
    await page.getOperatorList()
    const fontWidths = new Map<string, Map<string, number> | null>()
    const widthsOf = (name: string) => {
      if (!fontWidths.has(name)) {
        let font: PdfFont | null = null
        try { font = page.commonObjs.has(name) ? page.commonObjs.get(name) as PdfFont : null } catch { font = null }
        fontWidths.set(name, unicodeWidths(font))
      }
      return fontWidths.get(name) ?? null
    }

    let frags: Frag[] = []
    for (const item of content.items) {
      if (!('str' in item) || !item.str) continue
      const tr = item.transform as number[]
      frags.push({
        x: tr[4], y: tr[5], str: item.str, w: item.width,
        size: Math.hypot(tr[0], tr[1]) || 10,
        widths: widthsOf(item.fontName),
      })
    }
    // Точні позиції букв з малювання; текст сторінки — запасний шлях
    try {
      const drawn = await recordGlyphs(page as never)
      if (drawn?.some((f) => f.str.trim())) frags = drawn
    } catch {
      // лишаємось на тексті сторінки
    }
    if (frags.length === 0) continue

    const bodySize = mainFontSize(frags) || 10

    // Найбільший напис угорі першої сторінки — назва пісні
    if (n === 1) {
      const top = Math.max(...frags.map((f) => f.y))
      const biggest = frags
        .filter((f) => f.str.trim().length > 2 && top - f.y < 80)
        .sort((a, b) => b.size - a.size)[0]
      if (biggest && biggest.size > bodySize * 1.4) title = biggest.str.trim()
    }

    // Копірайт/футер: дрібний кегль, довгий рядок, унизу сторінки
    const bottom = Math.min(...frags.map((f) => f.y))
    const clean = frags.filter(
      (f) => !(f.size < bodySize * 0.8 && f.str.length > 60 && f.y - bottom < 40),
    )

    const columns = detectColumns(clean, bodySize)
    if (columns.length === 0) {
      pageRows.push(columnToLines(clean, bodySize))
    } else {
      // Кожну колонку читаємо цілком, зверху вниз, і лише потім переходимо далі
      for (const c of columns) {
        const rows = columnToLines(
          clean.filter((f) => {
            const center = f.x + f.w / 2
            return center >= c.min - 1 && center <= c.max + 1
          }),
          bodySize,
        )
        if (rows.some((r) => r.line.trim())) pageRows.push(rows)
      }
    }
  }

  // Колонки й сторінки розділяємо порожнім рядком
  const rows = pageRows.flatMap((r, i) => (i ? [{ line: '', glyphs: [] }, ...r] : r))
  const aligned = alignRows(rows)
  return { text: aligned.raw, chordPro: aligned.chordPro, pages: doc.numPages, title }
}

/* ── Точка входу ──────────────────────────────────────────────────── */

export async function readSongFile(
  file: File,
  onProgress?: (p: OcrProgress) => void,
): Promise<ImportedFile> {
  const ext = extOf(file.name)
  const title = titleFromFileName(file.name)

  if (IMAGE_EXT.includes(ext) || file.type.startsWith('image/')) {
    const { raw: text, chordPro } = alignRows(await readImage(file, onProgress))
    if (!text.trim()) {
      throw new Error(
        'На знімку не вдалося прочитати текст. Спробуй зняти рівніше, ближче ' +
        'і при кращому світлі — або зроби скріншот замість фото.',
      )
    }
    return { text, chordPro, title, kind: 'image', pages: 1 }
  }

  if (ext === 'pdf') {
    const { text, chordPro, pages, title: pdfTitle } = await readPdf(file)
    if (!text.trim()) {
      throw new Error(
        'У цьому PDF немає текстового шару — схоже, це скан або фото сторінки. ' +
        'Такий файл доведеться набрати вручну.',
      )
    }
    return { text, chordPro, title: pdfTitle || title, kind: 'pdf', pages }
  }

  if (ext === 'docx') {
    const { raw: text, chordPro } = alignRows(await readDocxRows(file))
    if (!text.trim()) throw new Error('Документ порожній або не містить тексту.')
    return { text, chordPro, title, kind: 'docx', pages: 1 }
  }

  if (TEXT_EXT.includes(ext) || file.type.startsWith('text/')) {
    const text = await file.text()
    return { text, title, kind: 'txt', pages: 1 }
  }

  if (ext === 'doc') {
    throw new Error('Старий формат .doc не підтримується — пересохрани як .docx або .txt.')
  }
  if (ext === 'heic') {
    throw new Error('Формат HEIC браузер не читає — пересохрани знімок у JPG чи PNG.')
  }
  throw new Error(
    `Формат .${ext || '?'} не підтримується. Підійдуть PDF, DOCX, TXT або знімок екрана.`,
  )
}
