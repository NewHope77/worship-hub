import { mergeSuffixLines } from '../chordpro/fromPlainText'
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

/** Сайт дописує до скопійованого рядок «More: <адреса сторінки>» */
const FOOTER = /^\s*More:\s*https?:\/\/(www\.)?holychords\.pro\/\S*\s*$/im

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

export function fromHolychordsCopy(text: string): { raw: string; chordPro: string } {
  const clean = text
    .replace(/\r\n?/g, '\n')
    .replace(/ /g, ' ')
    .split('\n')
    .filter((line) => !FOOTER.test(line))
    .map(calmHeading)
    .join('\n')
  return alignHolychords(mergeSuffixLines(clean))
}
