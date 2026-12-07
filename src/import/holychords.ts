import { isChordLine, mergeSuffixLines } from '../chordpro/fromPlainText'
import { alignHolychords } from './holychordsLayout'

/**
 * Пісня, скопійована зі сторінки holychords.pro.
 *
 * Завантажувати сторінку за посиланням більше не можна: з грудня 2026 сайт
 * навмисно віддає програмам текст без акордів («захист від парсингу» в його
 * власному коді), а акорди підтягує окремо, закодованими. Обходити цей захист
 * ми не будемо. Тому людина відкриває пісню на сайті, копіює текст з акордами
 * і вставляє його сюди.
 *
 * Скопійований текст — це ті самі рядки акордів над рядками слів, вирівняні
 * пробілами під пропорційний шрифт сайту. Розставляємо їх тим самим способом,
 * що й раніше при завантаженні за посиланням (holychordsLayout.ts), — тоді
 * кожен акорд стає над тією буквою, над якою його видно на сайті.
 */

/**
 * Сайт підписує скопійоване адресою сторінки: кнопка «Скопировать текст»
 * дописує голе посилання, ручне виділення — рядок «More: <адреса>».
 */
const FOOTER = /^\s*(?:More:\s*)?https?:\/\/(www\.)?holychords\.pro\/\S*\s*$/im

export function isHolychordsLink(url: string): boolean {
  return /^https?:\/\/(www\.)?holychords\.pro\/\d+/i.test(url.trim())
}

/** Чи схоже, що текст скопійовано з holychords (сайт сам підписує копію) */
export function looksCopiedFromHolychords(text: string): boolean {
  return FOOTER.test(text)
}

/**
 * Заголовки секцій сайт показує великими літерами (CSS), і так вони
 * й копіюються: «КУПЛЕТ:». У застосунку — звичайним регістром: «Куплет:».
 */
function calmHeading(line: string): string {
  const m = line.match(/^(\s*)([^\s:a-zа-яёіїєґ][^:a-zа-яёіїєґ]*?)(\s*:\s*)$/u)
  if (!m || !/\p{Lu}{2}/u.test(m[2])) return line
  const word = m[2].toLowerCase()
  return m[1] + word.charAt(0).toUpperCase() + word.slice(1) + m[3]
}

const isHeadingLine = (line: string) => /^\s*[^\s:][^:]{0,40}:\s*$/.test(line)

/**
 * Кнопка «Скопировать текст» ставить першим рядком назву й виконавця
 * («Назва Виконавець»), далі порожній рядок і саму пісню. Назва в пісні
 * вже є, тож цей рядок прибираємо — інакше він стане першим рядком тексту.
 */
function splitTitleLine(lines: string[]): { heading: string; rest: string[] } {
  const none = { heading: '', rest: lines }
  let i = 0
  while (i < lines.length && !lines[i].trim()) i++
  const first = lines[i]
  if (first === undefined || isChordLine(first) || isHeadingLine(first)) return none
  if (lines[i + 1]?.trim()) return none // одразу за ним текст — це вже пісня
  let j = i + 1
  while (j < lines.length && !lines[j].trim()) j++
  const next = lines[j]
  if (next === undefined || !(isChordLine(next) || isHeadingLine(next))) return none
  return { heading: first.trim(), rest: lines.slice(j) }
}

export interface HolychordsCopy {
  raw: string
  chordPro: string
  /** Перший рядок від кнопки «Скопировать текст»: «Назва Виконавець» */
  heading: string
}

export function fromHolychordsCopy(text: string): HolychordsCopy {
  let lines = text
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .split('\n')
  const signed = lines.some((line) => FOOTER.test(line))
  lines = lines.filter((line) => !FOOTER.test(line))
  let heading = ''
  if (signed) ({ heading, rest: lines } = splitTitleLine(lines))
  const clean = lines.map(calmHeading).join('\n').replace(/\s+$/, '')
  return { ...alignHolychords(mergeSuffixLines(clean)), heading }
}

/**
 * «Назва Виконавець» — сайт розділяє їх лише пробілом. Спершу шукаємо
 * в кінці виконавця, який уже є в базі; інакше ділимо там, де кирилична
 * назва переходить у латинське ім'я (Пришёл Ты… Hillsong United).
 * Якщо не вийшло — увесь рядок іде в назву, людина поправить.
 */
export function splitHolychordsHeading(
  heading: string,
  knownArtists: string[],
): { title: string; artist: string } {
  const h = heading.trim()
  const known = [...new Set(knownArtists.map((a) => a.trim()).filter((a) => a.length > 1))]
    .sort((a, b) => b.length - a.length)
  for (const a of known) {
    if (h.length > a.length + 1 && h.toLowerCase().endsWith(' ' + a.toLowerCase())) {
      return { title: h.slice(0, h.length - a.length).trim(), artist: h.slice(h.length - a.length) }
    }
  }
  const m = h.match(/^(.*[Ѐ-ӿ][^A-Za-z]*?)\s+([A-Z][A-Za-z0-9&'’.\- ]+)$/)
  if (m && !/[A-Za-z]/.test(m[1])) return { title: m[1].trim(), artist: m[2].trim() }
  return { title: h, artist: '' }
}
