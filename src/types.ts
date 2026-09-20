export type InstrumentId =
  | 'vocal' | 'keys' | 'bass' | 'egtr' | 'agtr' | 'drums' | 'sound'

export type ViewMode = 'text' | 'chords' | 'grid'

/** Показ пісні: розібраної, точно як в оригіналі, або сам вихідний файл */
export type Layout = 'parsed' | 'original' | 'file'

export type Theme = 'dark' | 'light'

/** Мова інтерфейсу: кнопки й налаштування. Тексти пісень не чіпає. */
export type UiLang = 'uk' | 'ru' | 'en'

export interface Instrument {
  id: InstrumentId
  name: string
  emoji: string
  /** Режим відображення пісні за замовчуванням для цього інструмента */
  defaultView: ViewMode
}

export interface Member {
  id: string
  /** Порожнє — учасника ще не назвали, показуємо його за інструментом */
  name: string
  instruments: InstrumentId[]
  isLeader: boolean
  /** Колір аватарки (tailwind-клас градієнта) */
  color: string
}

/** Персональні налаштування учасника — свої в кожного */
export interface MemberPrefs {
  viewMode: ViewMode
  fontSize: number
  showCapo: boolean
  /** Який показ відкривати за замовчуванням */
  layout: Layout
  /** Кегль моноширинного тексту в режимі оригіналу */
  rawFontSize: number
  /** Темний екран для сцени, світлий — для яскравого світла */
  theme: Theme
  /** Акорди крупніші, текст приглушений — для баса й барабанів */
  chordsAccent: boolean
  /** Скільки колонок — на широкому екрані дві вміщають удвічі більше */
  columns: 1 | 2
  /** Мова інтерфейсу */
  lang: UiLang
}

export type SectionKind =
  | 'intro' | 'verse' | 'prechorus' | 'chorus' | 'bridge'
  | 'instrumental' | 'tag' | 'outro' | 'other'

export interface Section {
  id: string
  kind: SectionKind
  /** Підпис, який видно: «Куплет 1», «Приспів», «Міст» */
  label: string
  /** Текст у ChordPro: акорди в квадратних дужках всередині рядка */
  body: string
}

/**
 * Розбір партії — відео, за яким музикант вчить свою партію.
 * Зберігається в пісні, тож знайдене одним доступне всій групі.
 */
export interface Tutorial {
  id: string
  instrument: InstrumentId
  url: string
  /** Необов'язковий підпис: «з другого куплета», «спрощений варіант» */
  note: string
  addedBy: string
}

export interface Song {
  id: string
  title: string
  author: string
  /** Тональність, у якій записані акорди в body */
  originalKey: string
  tempo: number | null
  timeSignature: string
  tags: string[]
  sections: Section[]
  /** Порядок секцій за замовчуванням (id секцій, можуть повторюватись) */
  arrangement: string[]
  youtubeUrl: string
  /** Загальні нотатки — бачать усі */
  notes: string
  /** Розбори партій по інструментах — спільні для групи */
  tutorials?: Tutorial[]
  /**
   * Пісня-першоджерело, якщо група співає переклад.
   *
   * Розбори партій знімають до оригіналу, а не до перекладу, тому шукати
   * їх треба саме за цими полями: у `title` й `author` лишається те, чим
   * група співає, а тут — як пісня зветься в оригіналі й хто її автор.
   */
  originalTitle?: string
  originalArtist?: string
  /** Оригінальний файл, з якого пісню імпортували — його можна відкрити як є */
  attachment?: { name: string; type: string; size: number }
  /**
   * Текст точно в тому вигляді, як його вставили або витягли з файлу —
   * з усіма відступами. Показується моноширинним шрифтом «як є».
   * Порожній у пісень, доданих до появи цього режиму.
   */
  raw: string
  createdBy: string
  updatedAt: number
}

/** Персональні налаштування учасника на конкретну пісню */
export interface SongPersonal {
  /** `${memberId}:${songId}` */
  id: string
  memberId: string
  songId: string
  /** Наскільки півтонів транспонувати відносно оригіналу */
  transpose: number
  capo: number
  viewMode: ViewMode | null
  /** Особиста нотатка — бачить тільки власник */
  note: string
  /** Темп для метронома — барабанщик ставить свій, не чіпаючи пісню */
  metronomeTempo?: number | null
  /** Розмір такту для метронома */
  metronomeSignature?: string
  /**
   * Свій варіант пісні файлом — його бачить лише власник.
   * Басист читає чарти з тактами й ступенями, а не текст з акордами;
   * решті групи його файл ні до чого, тому він лежить в особистому.
   */
  personalFile?: { name: string; type: string; size: number }
  /**
   * Що відкривати саме в цій пісні. Порожньо — застосунок вирішує сам:
   * є свій файл, значить його, інакше спільний текст.
   */
  layout?: Layout | null
}

export interface SetlistItem {
  id: string
  songId: string
  /** Транспонування для всієї групи в цьому сеті */
  transpose: number
  /** Порядок секцій саме для цього служіння; порожній = брати з пісні */
  arrangement: string[]
  leadMemberId: string | null
  note: string
}

/**
 * Частина сету зі своєю назвою: «Прославлення», «Поклоніння», «Перед словом».
 * На конференції таких блоків буває кілька, з різною кількістю пісень.
 */
export interface SetlistBlock {
  id: string
  title: string
  items: SetlistItem[]
}

export interface Setlist {
  id: string
  title: string
  /** ISO-дата YYYY-MM-DD */
  date: string
  blocks: SetlistBlock[]
  /** Плоский список із ранніх версій — перетворюється на один блок */
  items?: SetlistItem[]
  updatedAt: number
}

export interface AppData {
  members: Member[]
  songs: Song[]
  /**
   * Власний порядок пісень, який група виставила руками.
   * Порожній — показуємо за абеткою.
   */
  songOrder?: string[]
  setlists: Setlist[]
  personal: SongPersonal[]
  prefs: Record<string, MemberPrefs>
}

/**
 * Інструменти, для яких акорди справді потрібні.
 * Вокалісту й барабанщику вони лише заважають читати текст.
 */
const CHORD_INSTRUMENTS: InstrumentId[] = ['keys', 'agtr', 'egtr', 'bass']

/**
 * Стартові підписи, які застосунок роздав до того, як група вписала
 * справжні імена. Такі підписи — не імена, тож їх можна перекладати.
 */
const AUTO_NAMES = new Set([
  'Клавішниця', 'Акустика', 'Вокалістка', 'Електрогітара', 'Бас', 'Барабани', 'Звук',
])

export function hasRealName(member: { name: string }): boolean {
  const n = member.name.trim()
  return n.length > 0 && !AUTO_NAMES.has(n)
}

/** Чи потрібні цьому учаснику акорди взагалі */
export function needsChords(member: { instruments: InstrumentId[] } | null): boolean {
  return !!member?.instruments.some((i) => CHORD_INSTRUMENTS.includes(i))
}

/** Чи грає учасник на цьому інструменті */
export function playsInstrument(
  member: { instruments: InstrumentId[] } | null,
  id: InstrumentId,
): boolean {
  return !!member?.instruments.includes(id)
}

export const INSTRUMENTS: Instrument[] = [
  { id: 'vocal', name: 'Вокал', emoji: '🎤', defaultView: 'text' },
  { id: 'keys', name: 'Клавіші', emoji: '🎹', defaultView: 'chords' },
  { id: 'agtr', name: 'Акустика', emoji: '🎸', defaultView: 'chords' },
  { id: 'egtr', name: 'Електрогітара', emoji: '🎸', defaultView: 'chords' },
  { id: 'bass', name: 'Бас', emoji: '🎵', defaultView: 'grid' },
  { id: 'drums', name: 'Барабани', emoji: '🥁', defaultView: 'grid' },
  { id: 'sound', name: 'Звук', emoji: '🎚️', defaultView: 'text' },
]

export const SECTION_KINDS: Record<SectionKind, { label: string; color: string }> = {
  intro:        { label: 'Вступ',      color: 'text-slate-400 border-slate-600' },
  verse:        { label: 'Куплет',     color: 'text-sky-300 border-sky-700' },
  prechorus:    { label: 'Пре-приспів', color: 'text-violet-300 border-violet-700' },
  chorus:       { label: 'Приспів',    color: 'text-amber-300 border-amber-600' },
  bridge:       { label: 'Міст',       color: 'text-rose-300 border-rose-700' },
  instrumental: { label: 'Програш',    color: 'text-emerald-300 border-emerald-700' },
  tag:          { label: 'Тег',        color: 'text-teal-300 border-teal-700' },
  outro:        { label: 'Кінцівка',   color: 'text-slate-400 border-slate-600' },
  other:        { label: 'Інше',       color: 'text-slate-400 border-slate-600' },
}
