import { parseChord } from './transpose'

/**
 * Визначення тональності за акордами пісні.
 *
 * Досі тональність бралася зі здогаду при імпорті — найчастіше просто «G», —
 * і не мала нічого спільного з тим, що записано в чарті. Через це показник
 * тональності брехав, а вибір іншої відлічувався від хибної точки.
 *
 * Тут тональність виводиться з самих акордів: яка з 24 найкраще пояснює
 * їхній набір. Це той самий спосіб, яким це робить музикант — дивиться,
 * чим пісня починається й закінчується і які акорди в ній взагалі є.
 */

const PC: Record<string, number> = {
  C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, Fb: 4, 'E#': 5,
  F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10,
  B: 11, H: 11, Cb: 11, 'B#': 0,
}

const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']
const FLAT_KEYS = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Cb',
                           'Dm', 'Gm', 'Cm', 'Fm', 'Bbm', 'Ebm', 'Abm'])

/**
 * Ступені ладу й те, наскільки кожен характерний саме для нього.
 * Тоніка й домінанта важать найбільше — вони й визначають, де «дім».
 */
const MAJOR_DEGREES: Record<number, number> = {
  0: 3,    // тоніка
  7: 2.5,  // домінанта
  5: 2,    // субдомінанта
  9: 1.5,  // VI ступінь (паралельний мінор)
  2: 1.2,  // II
  4: 1,    // III
  11: 0.5, // VII
}

const MINOR_DEGREES: Record<number, number> = {
  0: 3,    // тоніка
  7: 2,    // V (у прославленні частіше мажорна)
  5: 2,    // IV
  3: 1.8,  // III — паралельний мажор
  10: 1.5, // VII
  8: 1.2,  // VI
  2: 1,    // II
}

interface Weighted { pc: number; weight: number; minorish: boolean }

/** Акорди з тексту ChordPro, у порядку появи */
export function chordsOf(body: string): string[] {
  return [...body.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1].trim()).filter(Boolean)
}

function weigh(chords: string[]): Weighted[] {
  const out: Weighted[] = []
  chords.forEach((raw, i) => {
    const parsed = parseChord(raw)
    if (!parsed) return
    const pc = PC[parsed.root]
    if (pc === undefined) return
    // Початок і кінець пісні найсильніше вказують на тоніку
    const edge = i === 0 || i === chords.length - 1 ? 2.5 : 1
    out.push({
      pc,
      weight: edge,
      minorish: /^m(?!aj)/.test(parsed.suffix),
    })
  })
  return out
}

function spell(pc: number, minor: boolean): string {
  const sharp = SHARP[((pc % 12) + 12) % 12] + (minor ? 'm' : '')
  const flat = FLAT[((pc % 12) + 12) % 12] + (minor ? 'm' : '')
  return FLAT_KEYS.has(flat) ? flat : sharp
}

/**
 * Найімовірніша тональність або порожній рядок, якщо акордів надто мало,
 * щоб говорити впевнено — краще не чіпати, ніж поставити навмання.
 */
export function detectKey(chords: string[]): string {
  const weighted = weigh(chords)
  if (weighted.length < 3) return ''

  let best = ''
  let bestScore = -1

  for (let tonic = 0; tonic < 12; tonic++) {
    for (const minor of [false, true]) {
      const degrees = minor ? MINOR_DEGREES : MAJOR_DEGREES
      let score = 0
      for (const c of weighted) {
        const degree = (((c.pc - tonic) % 12) + 12) % 12
        const base = degrees[degree] ?? -0.6 // чужий акорд трохи псує версію
        // Лад тоніки має збігатися з ладом самого акорду
        const fits = degree === 0 ? (minor === c.minorish ? 1.4 : 0.2) : 1
        score += base * c.weight * fits
      }
      if (score > bestScore) {
        bestScore = score
        best = spell(tonic, minor)
      }
    }
  }
  return best
}

/** Тональність прямо з тіла пісні у ChordPro */
export function detectKeyFromBody(body: string): string {
  return detectKey(chordsOf(body))
}

/**
 * Акорди з тексту «як у файлі»: там вони стоять окремими рядками над
 * словами, а не в квадратних дужках.
 */
export function chordsOfRaw(raw: string): string[] {
  const out: string[] = []
  for (const line of raw.replace(/\r\n?/g, '\n').split('\n')) {
    // Рядок зі словами пропускаємо: акорди в ньому — випадкові збіги
    if (/[Ѐ-ӿ]/.test(line)) continue
    for (const token of line.match(/\S+/g) ?? []) {
      const parsed = parseChord(token.replace(/^[([|]+|[)\]|]+$/g, ''))
      if (parsed && PC[parsed.root] !== undefined) out.push(token.replace(/^[([|]+|[)\]|]+$/g, ''))
    }
  }
  return out
}

/** Тональність із будь-якого вигляду пісні — із секцій або з тексту файлу */
export function detectSongKey(body: string, raw = ''): string {
  const fromBody = detectKey(chordsOf(body))
  if (fromBody) return fromBody
  return detectKey(chordsOfRaw(raw))
}

/**
 * Чи варто переписувати записану тональність на визначену.
 *
 * Та сама тональність іншими літерами (F# і Gb) і паралельна (A і F#m) —
 * не помилка, а питання назви: чіпати їх не можна. Виправляємо лише там,
 * де точка відліку справді інша, бо саме вона й ламає показник.
 */
export function keyIsWrong(written: string, detected: string): boolean {
  if (!written || !detected) return false
  const root = (k: string) => PC[k.replace(/m$/, '')]
  const a = root(written)
  const b = root(detected)
  if (a === undefined || b === undefined) return false

  const minorA = /m$/.test(written)
  const minorB = /m$/.test(detected)

  if (a === b) return false                                   // те саме, інше написання
  if (!minorA && minorB && (a + 9) % 12 === b) return false    // мажор і його паралельний мінор
  if (minorA && !minorB && (a + 3) % 12 === b) return false    // мінор і його паралельний мажор
  return true
}
