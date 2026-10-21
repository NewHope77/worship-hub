import { mergeSuffixLines, isChordToken } from '../chordpro/fromPlainText'
import { parseChord } from '../chordpro/transpose'
import { alignHolychords } from './holychordsLayout'

/**
 * Імпорт пісні за посиланням.
 *
 * Сторінку не можна завантажити напряму: браузер блокує запити на чужі сайти
 * (CORS), тож ходимо через публічний читач, який віддає ту саму сторінку
 * у вигляді, придатному для розбору.
 */

export interface LinkImport {
  /** Акорди рядком над текстом — для показу «як в оригіналі» */
  text: string
  /** Акорди вбудовані в текст над своїми буквами — для розібраного показу */
  chordPro: string
  title: string
  author: string
  originalKey: string
  source: string
}

const READER = 'https://r.jina.ai/'

export function isSupportedLink(url: string): boolean {
  return /^https?:\/\/(www\.)?holychords\.pro\/\d+/i.test(url.trim())
}

/**
 * Тональність сайт тримає класом на блоці з піснею — але тільки тоніку:
 * мінорна пісня в Em позначена просто «E», і її приймали за мі мажор.
 * Через це записана тональність розходилась з акордами в тексті.
 *
 * Мажор чи мінор видно з самих акордів: якщо на тоніці стоїть мінорний
 * акорд (Em, Em7, Em9), пісня мінорна.
 */
function keyFromClass(className: string, text: string): string {
  const candidate = className.trim().split(/\s+/).find((c) => /^[A-H][b#]?m?$/.test(c))
  if (!candidate) return 'C'
  if (candidate.endsWith('m')) return candidate

  // Рахуємо лише справжні акорди: англійське «Every» теж починається з E,
  // але мажорною тонікою від цього не стає
  let minor = 0
  let major = 0
  for (const token of text.split(/\s+/)) {
    if (!isChordToken(token)) continue
    const chord = parseChord(token)
    if (!chord || chord.root !== candidate) continue
    if (/^m(?!aj)/.test(chord.suffix)) minor++
    else major++
  }
  return minor > major ? `${candidate}m` : candidate
}

function cleanTitle(raw: string): string {
  return raw
    .split('|')[0]
    .replace(/\s*(аккорды|акорди|слова|текст песни|chords).*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

export async function importFromLink(url: string): Promise<LinkImport> {
  const clean = url.trim()
  if (!isSupportedLink(clean)) {
    throw new Error('Підтримуються посилання на пісню з holychords.pro — на кшталт holychords.pro/2332')
  }

  let html: string
  try {
    const response = await fetch(READER + clean, { headers: { 'x-return-format': 'html' } })
    if (!response.ok) throw new Error(`сервер відповів ${response.status}`)
    html = await response.text()
  } catch (e) {
    throw new Error(
      'Не вдалося відкрити сторінку. Перевір інтернет і саме посилання. ' +
      (e instanceof Error ? e.message : ''),
    )
  }

  const doc = new DOMParser().parseFromString(html, 'text/html')
  const block = doc.querySelector('#music_text')
  if (!block?.textContent?.trim()) {
    throw new Error('На сторінці не знайшлося тексту пісні — можливо, змінилася будова сайту.')
  }

  // Заголовок сторінки має вигляд «Виконавець Назва | аккорды | …»
  const heading = doc.querySelector('h2')?.textContent ?? ''
  const pageTitle = doc.querySelector('title')?.textContent ?? ''
  const artist = [...doc.querySelectorAll('a')]
    .find((a) => /\/artist\//.test(a.getAttribute('href') ?? ''))
    ?.textContent?.trim() ?? ''

  const title = cleanTitle(heading.split('\n')[0] || pageTitle) || 'Без назви'

  /*
   * Акорди на сайті вирівняні на око під пропорційний шрифт, а не за
   * кількістю символів — тож ставимо кожен над тією буквою, над якою він
   * стоїть на екрані сайту (докладно — у holychordsLayout.ts).
   */
  const aligned = alignHolychords(mergeSuffixLines(block.textContent.replace(/\r\n?/g, '\n')))

  return {
    text: aligned.raw,
    chordPro: aligned.chordPro,
    title: artist && title.startsWith(artist) ? title.slice(artist.length).trim() : title,
    author: artist,
    originalKey: keyFromClass(block.className, block.textContent),
    source: clean,
  }
}
