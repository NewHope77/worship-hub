import type { InstrumentId, Song } from './types'

/**
 * Пошук розборів партій на YouTube.
 *
 * Туторіали до пісень прославлення ніхто не складає в каталог — вони просто
 * лежать на YouTube. Тому застосунок не вигадує власної бібліотеки, а
 * відкриває готовий запит: виконавець, назва пісні й слова, якими такий
 * розбір підписують саме для цього інструмента. Знайдене посилання
 * зберігається в пісні, тож наступного разу шукати вже нікому не треба.
 */

/** Як підписують розбір партії — кирилицею і англійською */
const TERMS: Record<InstrumentId, { cyr: string; lat: string }> = {
  vocal: { cyr: 'вокал разбор', lat: 'vocal tutorial' },
  keys: { cyr: 'разбор на пианино клавиши', lat: 'keys piano tutorial' },
  agtr: { cyr: 'разбор на гитаре', lat: 'acoustic guitar tutorial' },
  egtr: { cyr: 'разбор соло электрогитара', lat: 'electric guitar tutorial' },
  bass: { cyr: 'разбор на басу', lat: 'bass tutorial' },
  drums: { cyr: 'разбор на барабанах', lat: 'drum tutorial' },
  sound: { cyr: 'сведение звука', lat: 'live sound mix' },
}

/**
 * Хвости на кшталт «(Live)», «[Official Video]», «(Lyrics)» у назві лише
 * зашумлюють пошук: розбір партії знімають не з концертного запису.
 */
function cleanTitle(title: string): string {
  return title
    .replace(/[([{][^)\]}]*(live|official|lyric|video|audio|cover|hd|4k)[^)\]}]*[)\]}]/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim() || title.trim()
}

/** Пісню шукають тією мовою, якою її співають */
function isCyrillic(text: string): boolean {
  return /[Ѐ-ӿ]/.test(text)
}

/** Що саме шукаємо: оригінал пісні, якщо він відомий, інакше — як є */
export type SongRef = Pick<Song, 'title' | 'author'> &
  Partial<Pick<Song, 'originalTitle' | 'originalArtist'>>

export interface SearchTarget {
  title: string
  artist: string
  /** Чи шукаємо саме оригінал — за ним і термінологія англійська */
  isOriginal: boolean
}

/**
 * Розбори партій знімають до оригіналу, а переклад ніхто не розбирає.
 * Тому шукаємо за оригінальною назвою й оригінальним виконавцем, щойно
 * вони відомі; виконавець перекладу для пошуку не годиться — він приведе
 * до зовсім іншого виконання.
 */
export function searchTarget(song: SongRef): SearchTarget {
  const title = (song.originalTitle ?? '').trim()
  const artist = (song.originalArtist ?? '').trim()
  return {
    title: cleanTitle(title || song.title),
    // Виконавець оригіналу корисний навіть сам по собі: він відсіває чужі
    // версії, хай навіть назва поки лишається перекладеною
    artist: artist || song.author.trim(),
    isOriginal: !!title,
  }
}

/** Чи варто підказати, що оригінал ще не вказано */
export function needsOriginal(song: SongRef): boolean {
  if ((song.originalTitle ?? '').trim()) return false
  return isCyrillic(song.title) || isCyrillic(song.author)
}

/**
 * Запит для пошуку. Виконавець важливий: під однією назвою буває
 * кілька різних пісень, а розбір потрібен саме до тієї.
 */
export function tutorialQuery(song: SongRef, instrument: InstrumentId): string {
  const terms = TERMS[instrument]
  const target = searchTarget(song)
  // Оригінал — завжди англійською: саме так підписані розбори до нього
  const words = target.isOriginal || !isCyrillic(`${target.title} ${target.artist}`)
    ? terms.lat
    : terms.cyr
  return [target.artist, target.title, words].filter(Boolean).join(' ')
}

export function youtubeSearchUrl(query: string): string {
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`
}

/** Пошук самої пісні — коли треба почути, як воно звучить */
export function originalQuery(song: SongRef): string {
  const target = searchTarget(song)
  return [target.artist, target.title].filter(Boolean).join(' ')
}

/**
 * Запит, яким шукають саме першоджерело перекладеної пісні —
 * щоб було з чого переписати оригінальну назву.
 */
export function findOriginalQuery(song: SongRef): string {
  return [song.author.trim(), song.title.trim(), 'оригинал english original version']
    .filter(Boolean).join(' ')
}

/** Чи схоже на посилання, яке варто зберігати */
export function looksLikeVideoLink(url: string): boolean {
  return /^https?:\/\/[^\s]+$/i.test(url.trim())
}

/** Коротка підказка, звідки відео — щоб у списку було видно джерело */
export function linkLabel(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '')
    return host === 'youtu.be' || host.endsWith('youtube.com') ? 'YouTube' : host
  } catch {
    return 'посилання'
  }
}
