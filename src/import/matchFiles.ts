/**
 * Зіставлення купи файлів із піснями, що вже є в базі.
 *
 * Люди називають файли по-різному: «00 No One Like The Lord.pdf»,
 * «Glorious Day Key_ D _ BPM_ 110 _ Time_ 4_4.pdf». Щоб гуртове
 * завантаження не перетворилось на ручне розкладання, назву чистимо від
 * усього службового й шукаємо найсхожішу пісню.
 */

/** Хвости, які додають до назви файлу, але до самої пісні вони не належать */
const NOISE_TAIL =
  /\s*[-–—_(\[]*\s*\b(key|bpm|tempo|time|tab|tabs|chords|chord\s*chart|chart|lyrics|sheet|аккорды|акорди|текст|слова|ноты|ноти)\b.*$/i

/** Порядковий номер спереду: «00 », «01. », «3 - » */
const LEADING_NUMBER = /^\s*\d{1,3}\s*[.)\-–—_]*\s+/

/** Дублікат від браузера: «(1)», «(2)», « copy» */
const COPY_SUFFIX = /\s*(?:\(\d+\)|копия|копія|copy)\s*$/i

/** Назва пісні, вгадана з імені файлу */
export function songNameFromFile(fileName: string): string {
  return fileName
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[_]+/g, ' ')
    .replace(NOISE_TAIL, '')
    .replace(LEADING_NUMBER, '')
    .replace(COPY_SUFFIX, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

/** Форма для порівняння: без регістру, розділових і дрібних відмінностей */
function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[’'`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/** Слова, які нічого не значать при порівнянні назв */
const STOP_WORDS = new Set(['the', 'a', 'an', 'live', 'feat', 'ft', 'official', 'version'])

function words(s: string): string[] {
  return normalize(s).split(' ').filter((w) => w && !STOP_WORDS.has(w))
}

/** Наскільки дві назви схожі: 0 — нічого спільного, 1 — те саме */
export function similarity(a: string, b: string): number {
  const left = words(a)
  const right = words(b)
  if (!left.length || !right.length) return 0

  const na = left.join(' ')
  const nb = right.join(' ')
  if (na === nb) return 1
  // Назва файлу часто довша за назву пісні — входження теж вважаємо збігом
  if (na.includes(nb) || nb.includes(na)) return 0.9

  const setB = new Set(right)
  const common = left.filter((w) => setB.has(w)).length
  return (2 * common) / (left.length + right.length)
}

export interface Candidate {
  id: string
  title: string
}

export interface Match {
  /** Знайдена пісня або null, якщо нічого схожого */
  song: Candidate | null
  score: number
  /** Назва, яку дамо новій пісні, якщо нічого не знайшлося */
  guessedTitle: string
}

/**
 * Нижче цієї межі збіг радше випадковий — краще запропонувати нову пісню,
 * ніж мовчки причепити чарт не до тієї.
 */
const CONFIDENT = 0.6

export function matchFile(fileName: string, songs: Candidate[]): Match {
  const guessedTitle = songNameFromFile(fileName)
  let best: Candidate | null = null
  let bestScore = 0

  for (const song of songs) {
    const score = similarity(guessedTitle, song.title)
    if (score > bestScore) {
      bestScore = score
      best = song
    }
  }

  return {
    song: bestScore >= CONFIDENT ? best : null,
    score: bestScore,
    guessedTitle: guessedTitle || 'Без назви',
  }
}
