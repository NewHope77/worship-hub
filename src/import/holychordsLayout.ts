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
 * Тут сторінка сайту відтворюється точно: для кожного символу відома його
 * ширина в шрифті сайту, для кожної пари букв — кернінг (як шрифт
 * присуває «Т» до «ы»), плюс міжлітерний інтервал −1px, з яким сайт
 * набирає текст (holychordsMetrics.json — самі числа, зняті зі сторінок
 * holychords). Модель повторює положення кожної букви сайту з точністю
 * до 0.01px, тож акорд ставиться над тією буквою, над якою на сайті
 * стоїть лівий край його першої літери.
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

/** Три накреслення сайту: тонкий текст, жирний акорд і дрібний суфікс акорду (від першої цифри) */
type Style = 'text' | 'chord' | 'suffix'

/** Ширини в тисячних кегля; жирні акорд і суфікс — те саме накреслення різного кеглю */
const WIDTH: Record<Style, Table> = { text: metrics.text, chord: metrics.bold, suffix: metrics.bold }
/** Пікселів на одиницю ширини: кегль сайту 14px, суфікс — 11.2px */
const UNIT: Record<Style, number> = metrics.unit
/** Текст сайт набирає з letter-spacing: -1px, акорди — без нього */
const SPACING: Record<Style, number> = { text: -1, chord: 0, suffix: 0 }

/** Кернінг записано рядками «буква-число;» для кожної першої букви пари */
function readKerning(rows: Record<string, string>): Map<string, number> {
  const pairs = new Map<string, number>()
  for (const [first, row] of Object.entries(rows)) {
    const chars = [...row]
    let i = 0
    while (i < chars.length) {
      const second = chars[i++]
      let value = ''
      while (i < chars.length && chars[i] !== ';') value += chars[i++]
      i++
      pairs.set(first + second, Number(value))
    }
  }
  return pairs
}
const KERN_TEXT = readKerning(metrics.kernText)
const KERN_BOLD = readKerning(metrics.kernBold)
const KERN: Record<Style, Map<string, number>> = { text: KERN_TEXT, chord: KERN_BOLD, suffix: KERN_BOLD }

/** Невідомий символ рахуємо як «о» — середню за шириною букву */
const advance = (ch: string, style: Style) =>
  (WIDTH[style][ch] ?? WIDTH[style]['о'] ?? WIDTH.text['о']) * UNIT[style] + SPACING[style]

/**
 * Лівий край кожного символу в пікселях. Кернінг діє лише всередині
 * суцільного шматка одного накреслення — як у браузері, де жирний акорд
 * і тонкий текст поруч набираються окремо.
 */
function layout(chars: string[], styles: Style[], runs: number[]): number[] {
  const left: number[] = []
  let x = 0
  for (let i = 0; i < chars.length; i++) {
    left.push(x)
    x += advance(chars[i], styles[i])
    if (i + 1 < chars.length && runs[i + 1] === runs[i]) {
      x += (KERN[styles[i]].get(chars[i] + chars[i + 1]) ?? 0) * UNIT[styles[i]]
    }
  }
  left.push(x)
  return left
}

/** Лівий край кожного символу рядка акордів — так, як його малює сайт */
function chordLineEdges(chordLine: string): number[] {
  const chars = [...chordLine]
  const styles: Style[] = new Array(chars.length).fill('text')
  // Номер суцільного шматка: тонкий текст між акордами, корінь акорду, суфікс
  const runs: number[] = new Array(chars.length).fill(0)
  let run = 0
  let last = -1
  for (const m of chordLine.matchAll(SITE_CHORD)) {
    if (!m[0]) continue
    const start = m.index ?? 0
    for (let k = last + 1; k < start; k++) runs[k] = run
    run++
    const digit = m[0].search(/[0-9]/)
    for (let k = 0; k < m[0].length; k++) {
      const suffix = digit >= 0 && k >= digit
      styles[start + k] = suffix ? 'suffix' : 'chord'
      if (suffix && k === digit) run++
      runs[start + k] = run
    }
    run++
    last = start + m[0].length - 1
  }
  for (let k = last + 1; k < chars.length; k++) runs[k] = run
  return layout(chars, styles, runs)
}

/*
 * Кожен акорд сайт малює так: корінь звичайним жирним, а все від першої
 * цифри — дрібним суфіксом (Em9 → Em + 9). Це враховано в chordLineEdges.
 */

export interface Placed {
  chord: string
  /** Колонка акорду в рядку акордів джерела */
  col: number
  /** Буква тексту, над якою акорд стоїть на сайті; довжина тексту — після нього */
  at: number
}

/** Над якими буквами стоять акорди рядка — так, як це видно на сайті */
export function placeChords(chordLine: string, textLine: string): Placed[] {
  const text = [...textLine]
  const edges = layout(text, new Array(text.length).fill('text'), new Array(text.length).fill(0))
  const left = chordLineEdges(chordLine)
  const placed: Placed[] = []
  for (const m of chordLine.matchAll(/\S+/g)) {
    if (!isChordToken(m[0])) continue
    const col = m.index ?? 0
    const x = left[col] ?? 0
    // Буква, під якою лівий край першої літери акорду
    let at = edges.findIndex((edge, i) => i < text.length && x + 0.01 >= edge && x + 0.01 < edges[i + 1])
    if (at < 0) at = x < 0 ? 0 : text.length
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
