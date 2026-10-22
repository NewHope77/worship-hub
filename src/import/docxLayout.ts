/**
 * Word: де стоїть кожен символ.
 *
 * У .docx координат немає — лише текст із пробілами і шрифт, яким його
 * показує Word. Автор вирівнював акорди пробілами саме під цей шрифт:
 * у Arial пробіл утричі вужчий за «ш», тож за номером символу акорд
 * з'їжджав би праворуч. Тому положення кожного символу рахуємо так, як
 * його розставить Word: за ширинами шрифту документа (fontMetrics.json —
 * самі числа, зняті з Arial, Calibri, Times New Roman та інших) з його
 * кеглем, жирністю, табуляціями й відступами. Кернінгу Word за
 * замовчуванням не застосовує, тож ширин досить.
 */
import metrics from './fontMetrics.json'
import type { Glyph, PageRow } from './visualLayout'

interface RunProps {
  /** Шрифт для латиниці */
  ascii?: string
  /** Шрифт для решти символів, зокрема кирилиці */
  hAnsi?: string
  /** Кегль, pt */
  size?: number
  bold?: boolean
  /** Розрядка між символами, pt */
  spacing?: number
}

interface Style {
  basedOn?: string
  run: RunProps
}

interface Theme {
  minor: string
  major: string
}

const CHAR_INDEX = new Map([...metrics.chars].map((ch, i) => [ch, i]))
type FontName = keyof typeof metrics.fonts

/** Шрифт документа → наша таблиця ширин: той самий або найближчий за виглядом */
function tableFor(font: string | undefined, bold: boolean): number[] {
  const name = (font ?? '').trim()
  const known = (Object.keys(metrics.fonts) as FontName[]).find((f) => f.toLowerCase() === name.toLowerCase())
  const pick: FontName = known
    ?? (/calibri|carlito|aptos/i.test(name) ? 'Calibri'
      : /courier|mono|consol|menlo/i.test(name) ? 'Courier New'
        : /helvetica/i.test(name) ? 'Helvetica'
          : /roboto/i.test(name) ? 'Roboto'
            : /open ?sans|segoe/i.test(name) ? 'Open Sans'
              : /verdana/i.test(name) ? 'Verdana'
                : /tahoma/i.test(name) ? 'Tahoma'
                  : /georgia/i.test(name) ? 'Georgia'
                    : /times|tinos|cambria|caladea|serif|garamond|book|palatino/i.test(name) ? 'Times New Roman'
                      : 'Arial')
  return metrics.fonts[pick][bold ? 'bold' : 'regular']
}

/** Ширина символу в pt */
function advance(ch: string, props: RunProps): number {
  const font = ch.charCodeAt(0) < 128 ? props.ascii ?? props.hAnsi : props.hAnsi ?? props.ascii
  const table = tableFor(font, !!props.bold)
  const at = CHAR_INDEX.get(ch)
  let units = at !== undefined ? table[at] : -1
  // Символу в таблиці немає — беремо середню букву «о»
  if (units === undefined || units < 0) units = table[CHAR_INDEX.get('о') ?? 0]
  return (units / 1000) * (props.size ?? 10) + (props.spacing ?? 0)
}

const attr = (el: Element | null | undefined, name: string) => el?.getAttribute(name) ?? undefined

function child(el: Element | null | undefined, name: string): Element | null {
  if (!el) return null
  for (const c of Array.from(el.children)) if (c.nodeName === name) return c
  return null
}

/** Прапорець Word: <w:b/> — так, <w:b w:val="0"/> — ні */
function flag(el: Element | null): boolean | undefined {
  if (!el) return undefined
  const v = attr(el, 'w:val')
  return v === undefined || !/^(0|false|off)$/i.test(v)
}

function readRun(rPr: Element | null, theme: Theme): RunProps {
  if (!rPr) return {}
  const fonts = child(rPr, 'w:rFonts')
  const themed = (name: string | undefined) =>
    name ? (/^major/i.test(name) ? theme.major : theme.minor) : undefined
  const sz = attr(child(rPr, 'w:sz'), 'w:val')
  const spacing = attr(child(rPr, 'w:spacing'), 'w:val')
  const out: RunProps = {
    ascii: attr(fonts, 'w:ascii') ?? themed(attr(fonts, 'w:asciiTheme')),
    hAnsi: attr(fonts, 'w:hAnsi') ?? themed(attr(fonts, 'w:hAnsiTheme')),
    size: sz ? Number(sz) / 2 : undefined,
    bold: flag(child(rPr, 'w:b')),
    spacing: spacing ? Number(spacing) / 20 : undefined,
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined)) as RunProps
}

const merge = (...layers: RunProps[]): RunProps => Object.assign({}, ...layers)

function parse(xml: string | undefined): Document | null {
  if (!xml) return null
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  return doc.querySelector('parsererror') ? null : doc
}

/** Стиль разом з тими, на яких він побудований */
function styleChain(styles: Map<string, Style>, id: string | undefined): RunProps {
  const chain: RunProps[] = []
  const seen = new Set<string>()
  while (id && styles.has(id) && !seen.has(id)) {
    seen.add(id)
    const style = styles.get(id)!
    chain.unshift(style.run)
    id = style.basedOn
  }
  return merge(...chain)
}

/** Рядки документа з розміщеними символами */
export async function readDocxRows(file: File): Promise<PageRow[]> {
  const { unzipSync } = await import('fflate')
  const zip = unzipSync(new Uint8Array(await file.arrayBuffer()))
  const text = (path: string) => (zip[path] ? new TextDecoder('utf-8').decode(zip[path]) : undefined)

  const doc = parse(text('word/document.xml'))
  if (!doc) throw new Error('Це не схоже на документ Word — не вдалося прочитати word/document.xml.')

  // Шрифти теми: «основний» і «заголовків»
  const themeDoc = parse(text('word/theme/theme1.xml'))
  const latin = (group: string) =>
    themeDoc?.getElementsByTagName(group)[0]?.getElementsByTagName('a:latin')[0]?.getAttribute('typeface') ?? undefined
  const theme: Theme = { minor: latin('a:minorFont') ?? 'Calibri', major: latin('a:majorFont') ?? 'Calibri' }

  // Стилі й типові налаштування документа
  const stylesDoc = parse(text('word/styles.xml'))
  const styles = new Map<string, Style>()
  let defaults: RunProps = {}
  let defaultParagraph: string | undefined
  if (stylesDoc) {
    defaults = readRun(stylesDoc.getElementsByTagName('w:rPrDefault')[0]?.getElementsByTagName('w:rPr')[0] ?? null, theme)
    for (const s of Array.from(stylesDoc.getElementsByTagName('w:style'))) {
      const id = attr(s, 'w:styleId')
      if (!id) continue
      styles.set(id, { basedOn: attr(child(s, 'w:basedOn'), 'w:val'), run: readRun(child(s, 'w:rPr'), theme) })
      if (attr(s, 'w:type') === 'paragraph' && /^(1|true|on)$/i.test(attr(s, 'w:default') ?? '')) defaultParagraph = id
    }
  }

  // Крок табуляції за замовчуванням: 720 twips = 36pt
  const settings = parse(text('word/settings.xml'))
  const tabStep = Number(attr(settings?.getElementsByTagName('w:defaultTabStop')[0], 'w:val') ?? 720) / 20 || 36

  const rows: PageRow[] = []
  for (const p of Array.from(doc.getElementsByTagName('w:p'))) {
    const pPr = child(p, 'w:pPr')
    const paragraphRun = merge(defaults, styleChain(styles, attr(child(pPr, 'w:pStyle'), 'w:val') ?? defaultParagraph))
    const ind = child(pPr, 'w:ind')
    const twips = (name: string) => Number(attr(ind, name) ?? 0) / 20
    const left = twips('w:left') || twips('w:start')
    const firstLine = twips('w:firstLine') - twips('w:hanging')
    // Власні позиції табуляції абзацу
    const stops = Array.from(child(pPr, 'w:tabs')?.children ?? [])
      .filter((t) => attr(t, 'w:val') !== 'clear')
      .map((t) => Number(attr(t, 'w:pos') ?? 0) / 20)
      .sort((a, b) => a - b)

    let line = ''
    let glyphs: Glyph[] = []
    let x = left + firstLine
    let run: RunProps = paragraphRun
    const push = (ch: string, width: number) => {
      glyphs.push({ ch, left: x, right: x + width })
      x += width
    }
    const endRow = () => {
      rows.push({ line, glyphs })
      line = ''
      glyphs = []
      x = left
    }

    const walker = document.createTreeWalker(p, NodeFilter.SHOW_ELEMENT)
    for (let node = walker.currentNode as Element | null; node; node = walker.nextNode() as Element | null) {
      switch (node.nodeName) {
        case 'w:r':
          run = merge(paragraphRun, styleChain(styles, attr(child(child(node, 'w:rPr'), 'w:rStyle'), 'w:val')),
            readRun(child(node, 'w:rPr'), theme))
          break
        case 'w:t':
          for (const ch of node.textContent ?? '') {
            line += ch
            push(ch, advance(ch, run))
          }
          break
        case 'w:tab': {
          if (node.parentElement?.nodeName === 'w:tabs') break // опис позицій, не символ
          const next = stops.find((s) => s > x + 0.01) ?? (Math.floor((x - left) / tabStep) + 1) * tabStep + left
          line += '    '
          push(' ', next - x)
          break
        }
        case 'w:br':
          endRow()
          break
      }
    }
    endRow()
  }
  return rows
}
