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

/**
 * Запит для пошуку. Виконавець важливий: під однією назвою буває
 * кілька різних пісень, а розбір потрібен саме до вашої версії.
 */
export function tutorialQuery(song: Pick<Song, 'title' | 'author'>, instrument: InstrumentId): string {
  const terms = TERMS[instrument]
  const words = isCyrillic(`${song.title} ${song.author}`) ? terms.cyr : terms.lat
  return [song.author.trim(), cleanTitle(song.title), words].filter(Boolean).join(' ')
}

export function youtubeSearchUrl(query: string): string {
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`
}

/** Пошук оригіналу пісні — коли треба почути, як воно звучить */
export function originalQuery(song: Pick<Song, 'title' | 'author'>): string {
  return [song.author.trim(), cleanTitle(song.title)].filter(Boolean).join(' ')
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
