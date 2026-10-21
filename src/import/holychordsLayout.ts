/**
 * Розкладка акордів з holychords — так, як їх бачить людина на сайті.
 *
 * Автори чартів на holychords вирівнюють акорди не за кількістю символів,
 * а на око: дивлячись на сайт, де текст набрано пропорційним шрифтом.
 * Пробіл там утричі вужчий за букву, тож пробілів у рядку акордів
 * набирається більше, ніж букв до потрібного місця. Якщо брати акорд
 * за номером символу, він з'їжджає праворуч — на «Агнец в небесах»
 * 41 акорд із 71 вилітав за кінець рядка.
 *
 * Тут розкладка відтворюється за шириною: для кожного символу відомо,
 * скільки він займає на екрані сайту (holychordsMetrics.json, виміряно
 * на сторінках holychords), і акорд ставиться над тією буквою, над якою
 * він стоїть там. Перевірено на 7 піснях, 413 акордах: над тим самим
 * словом — 98%, над тією самою буквою — 92%, найбільший промах — 1 буква
 * (решту забирає кернінг шрифту, якого без самого шрифту не відтворити).
 */
import metrics from './holychordsMetrics.json'
import { isChordLine, isChordToken } from '../chordpro/fromPlainText'

/*
 * Саме цим виразом holychords знаходить акорди в рядку й робить їх жирними
 * (плагін jquery-ui.trp.js, chordReplaceRegex). Кожен корінь із суфіксом —
 * окремо: у «G/H» це два акорди, а скісна між ними лишається тонким
 * текстом. Тому й ширину рахуємо так само — інакше розкладка розходиться
 * після кожного акорду з басом.
 */
const SUFFIXES = '2|5|6|7|9|11|13|\\+|\\+2|\\+4|\\+5|\\+6|\\+7|\\+9|\\+11|\\+13|6\\/9|7\\-5|7\\-9|7\\#5|' +
  '\\#5|7\\#9|\\#9|7\\+3|7\\+5|7\\+9|7b5|7b9|7sus2|7sus4|sus4|add2|add4|add5|add6|add9|aug|dim|dim7|' +
  'm\\/maj7|m6|m7|m7b5|m9|m11|m13|maj|maj7|maj9|maj11|maj13|mb5|m|sus|sus2|sus4|m7add11|add11|b5|-5|4'
const SITE_CHORD = new RegExp(`[A-H][b\\#]?(?:${SUFFIXES})*`, 'g')

type Table = Record<string, number>
const TEXT = metrics.text as Table
const CHORD = metrics.chord as Table
const SUFFIX = metrics.suffix as Table

/*
 * Підібрано на всіх семи піснях і перевірено на кожній окремо, коли
 * модель її не бачила, — від пісні до пісні значення майже не міняються,
 * тобто це властивість сайту, а не підгонка під одну пісню.
 */
/** Ширина пробілу в рядку акордів, пікселів */
const GAP_SPACE = 2.75
/** Наскільки лівий край акорду може заходити на попередню букву */
const EDGE_SHIFT = -1.5
/** Жирні акорди на сайті трохи вужчі, ніж сума ширин їхніх символів */
const CHORD_SCALE = 0.98

/** Невідомий символ рахуємо як «о» — середню за шириною букву */
const fallback = (t: Table) => t['о'] ?? 7

/*
 * Кожен акорд сайт малює так: корінь звичайним жирним, а все від першої
 * цифри — дрібним суфіксом (Em9 → Em + 9). Це враховано в leftEdges.
 */

export interface Placed {
  chord: string
  /** Колонка акорду в рядку акордів джерела */
  col: number
  /** Буква тексту, над якою акорд стоїть на сайті; довжина тексту — після нього */
  at: number
}

/**
 * Лівий край кожного символу рядка акордів у пікселях — так, як його
 * малює сайт: збіги його виразу жирні, решта (пробіли, «/», дужки) тонка.
 */
function leftEdges(chordLine: string): number[] {
  const bold: (Table | null)[] = new Array(chordLine.length).fill(null)
  for (const m of chordLine.matchAll(SITE_CHORD)) {
    if (!m[0]) continue
    const start = m.index ?? 0
    const digit = m[0].search(/[0-9]/)
    for (let k = 0; k < m[0].length; k++) bold[start + k] = digit >= 0 && k >= digit ? SUFFIX : CHORD
  }
  const left: number[] = []
  let x = 0
  for (let i = 0; i < chordLine.length; i++) {
    left.push(x)
    const ch = chordLine[i]
    const table = bold[i]
    if (table) x += (table[ch] ?? fallback(table)) * CHORD_SCALE
    else x += ch === ' ' ? GAP_SPACE : (TEXT[ch] ?? fallback(TEXT))
  }
  return left
}

/** Над якими буквами стоять акорди рядка — так, як це видно на сайті */
export function placeChords(chordLine: string, textLine: string): Placed[] {
  // Правий край кожної букви тексту в пікселях
  const right: number[] = []
  let acc = 0
  for (const ch of textLine) right.push((acc += TEXT[ch] ?? fallback(TEXT)))

  const left = leftEdges(chordLine)
  const placed: Placed[] = []
  for (const m of chordLine.matchAll(/\S+/g)) {
    if (!isChordToken(m[0])) continue
    const col = m.index ?? 0
    const x = left[col] ?? 0
    let at = right.findIndex((r) => r > x + EDGE_SHIFT)
    if (at < 0) at = textLine.length
    placed.push({ chord: m[0], col, at })
  }
  return placed
}

/** Рядок тексту з акордами в ChordPro: [Em]Слава — акорд перед своєю буквою */
function toChordPro(textLine: string, placed: Placed[]): string {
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
function toMonospaceLine(placed: Placed[]): string {
  let out = ''
  for (const { chord, at } of placed) {
    const col = Math.max(at, out.length ? out.length + 1 : 0)
    out = out.padEnd(col, ' ') + chord
  }
  return out
}

/** Чи рядок — справжні слова пісні, а не заголовок чи порожнеча */
function isLyric(line: string | undefined): line is string {
  return line !== undefined && !isChordLine(line) && /\p{L}{2,}/u.test(line)
}

/**
 * Перекладає пісню з holychords у два вигляди з тією самою розкладкою:
 *  - `chordPro` — акорди вбудовані в текст (для показу «Розібрано»);
 *  - `raw` — акорди рядком над текстом для моноширинного показу.
 */
export function alignHolychords(text: string): { raw: string; chordPro: string } {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const raw: string[] = []
  const chordPro: string[] = []

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (!isChordLine(line)) {
      raw.push(line)
      chordPro.push(line)
      continue
    }
    const next = lines[i + 1]
    if (isLyric(next)) {
      const placed = placeChords(line, next)
      raw.push(toMonospaceLine(placed), next)
      chordPro.push(toChordPro(next, placed))
      i += 1 // рядок тексту вже спожито
      continue
    }
    // Рядок самих акордів — вступ, програш: просто акорди підряд
    raw.push(line)
    chordPro.push((line.match(/\S+/g) ?? []).map((t) => (isChordToken(t) ? `[${t}]` : t)).join(' '))
  }

  return { raw: raw.join('\n'), chordPro: chordPro.join('\n') }
}
