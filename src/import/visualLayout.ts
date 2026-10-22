/**
 * Акорди над тими буквами, над якими їх бачить людина на сторінці.
 *
 * Чарти майже завжди набирають звичайним, не моноширинним шрифтом: пробіл
 * там утричі вужчий за букву, «ш» удвічі ширша за «і». Автор ставить акорд
 * на око, дивлячись на свій екран, тож номер символу в рядку нічого не
 * означає — важливо лише, над якою буквою акорд видно. Тому файл
 * розбирається не на символи, а на розміщені символи: де кожен з них
 * починається й закінчується на сторінці. Звідки ці координати — справа
 * формату: PDF їх має сам, на знімку їх дає розпізнавання, у Word їх
 * доводиться порахувати за ширинами шрифту.
 *
 * Тут спільне для всіх: акорд стає над тією буквою рядка тексту, під якою
 * опинився лівий край його першої літери.
 */
import { chordName, isChordLine, isChordToken } from '../chordpro/fromPlainText'

/** Символ на сторінці. Одиниці будь-які, аби однакові в межах сторінки */
export interface Glyph {
  ch: string
  left: number
  right: number
}

/** Рядок сторінки: як текст і як розміщені символи (порожній — без символів) */
export interface PageRow {
  /** Рядок для показу «як в оригіналі», коли пари «акорди + текст» немає */
  line: string
  glyphs: Glyph[]
}

export interface Placed {
  chord: string
  /** Буква тексту, над якою стоїть акорд; довжина тексту — після нього */
  at: number
}

/** Межа після кожного символу — посередині проміжку до наступного */
function boundaries(glyphs: Glyph[]): number[] {
  return glyphs.map((g, i) => (i + 1 < glyphs.length ? (g.right + glyphs[i + 1].left) / 2 : g.right))
}

/** Над якими буквами рядка тексту стоять акорди рядка над ним */
export function placeByGeometry(chordRow: Glyph[], textRow: Glyph[]): Placed[] {
  const ends = boundaries(textRow)
  const placed: Placed[] = []
  let i = 0
  while (i < chordRow.length) {
    if (!chordRow[i].ch.trim()) { i++; continue }
    let j = i
    while (j < chordRow.length && chordRow[j].ch.trim()) j++
    const token = chordRow.slice(i, j).map((g) => g.ch).join('')
    if (isChordToken(token)) {
      const x = chordRow[i].left
      const at = ends.findIndex((end) => x < end)
      placed.push({ chord: chordName(token), at: at < 0 ? textRow.length : at })
    }
    i = j
  }
  return placed
}

/** Рядок тексту з акордами в ChordPro: [Em]Слава — акорд перед своєю буквою */
export function toChordPro(textLine: string, placed: Placed[]): string {
  let out = textLine.replace(/\s+$/, '')
  for (let i = placed.length - 1; i >= 0; i--) {
    const { chord, at } = placed[i]
    if (at >= out.length) out = `${out} [${chord}]`
    else out = `${out.slice(0, at)}[${chord}]${out.slice(at)}`
  }
  // Кілька звислих акордів у кінці — у порядку, а не задом наперед
  return out.replace(/((?: \[[^\]]+\])+)$/, (tail) =>
    ' ' + [...tail.matchAll(/\[[^\]]+\]/g)].map((m) => m[0]).reverse().join(' '))
}

/**
 * Рядок акордів для показу «як в оригіналі» моноширинним шрифтом: кожен
 * акорд на колонці своєї букви. Щільні акорди, що не вміщаються, зсуваються
 * праворуч рівно настільки, щоб не налізти на попередній.
 */
export function toMonospaceLine(placed: Placed[]): string {
  let out = ''
  for (const { chord, at } of placed) {
    const col = Math.max(at, out.length ? out.length + 1 : 0)
    out = out.padEnd(col, ' ') + chord
  }
  return out
}

/** Чи рядок — справжні слова пісні, а не заголовок чи порожнеча */
export function isLyric(line: string | undefined): line is string {
  return line !== undefined && !isChordLine(line) && /\p{L}{2,}/u.test(line)
}

/** Рядок самих акордів (вступ, програш) у ChordPro — акорди підряд */
export function chordsOnlyToChordPro(line: string): string {
  return (line.match(/\S+/g) ?? []).map((t) => (isChordToken(t) ? `[${chordName(t)}]` : t)).join(' ')
}

/**
 * Збирає сторінку у два вигляди з тією самою розкладкою:
 *  - `chordPro` — акорди вбудовані в текст (для показу «Розібрано»);
 *  - `raw` — акорди рядком над текстом для моноширинного показу.
 */
export function alignRows(rows: PageRow[]): { raw: string; chordPro: string } {
  const raw: string[] = []
  const chordPro: string[] = []

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    if (!isChordLine(row.line)) {
      raw.push(row.line)
      chordPro.push(row.line)
      continue
    }
    const next = rows[i + 1]
    if (next && isLyric(next.line) && next.glyphs.length) {
      const text = next.glyphs.map((g) => g.ch).join('').replace(/\s+$/, '')
      const placed = placeByGeometry(row.glyphs, next.glyphs)
      raw.push(toMonospaceLine(placed), text)
      chordPro.push(toChordPro(text, placed))
      i += 1 // рядок тексту вже спожито
      continue
    }
    raw.push(row.line)
    chordPro.push(chordsOnlyToChordPro(row.line))
  }

  return { raw: raw.join('\n'), chordPro: chordPro.join('\n') }
}
