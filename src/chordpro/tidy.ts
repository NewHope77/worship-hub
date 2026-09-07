/**
 * Прибирання пісні, доданої з файлу чи знімка.
 *
 * У режимі «як в оригіналі» текст показується символ у символ — разом з усім,
 * що потрапило у файл: службовими рядками з тривалістю, і акордами, які
 * стоять далеко за кінцем свого рядка. Через це акорди виглядають так, ніби
 * живуть окремо від слів. Тут це впорядковується, а прив'язка акордів до
 * складів зберігається: посуваються тільки ті, під якими тексту немає.
 */
import { isChordLine, isChordToken } from './fromPlainText'

/**
 * У чартах акорди часто беруть у дужки й розбавляють позначками: «(- E2)»,
 * «(Am)», «| D9 |». Для прибирання цього достатньо, щоб такий рядок теж
 * вважався рядком акордів — інакше він лишається розтягнутим.
 */
function chordCore(token: string): string {
  return token.replace(/^[([{|‖\-–—]+/, '').replace(/[)\]}|‖\-–—]+$/, '')
}

function isChordishToken(token: string): boolean {
  const core = chordCore(token)
  return core === '' || isChordToken(core)
}

/** Рядок з акордів, хай і в дужках чи з рисками між ними */
function isChordishLine(line: string): boolean {
  if (isChordLine(line)) return true
  if (!line.trim() || /[Ѐ-ӿ]/.test(line)) return false
  const tokens = tokensOf(line)
  if (!tokens.some((t) => isChordToken(chordCore(t.text)))) return false
  return tokens.every((t) => isChordishToken(t.text))
}

interface Token { text: string; col: number }

function tokensOf(line: string): Token[] {
  const out: Token[] = []
  const re = /\S+/g
  let m: RegExpExecArray | null
  while ((m = re.exec(line)) !== null) out.push({ text: m[0], col: m.index })
  return out
}

/**
 * Службовий рядок: тривалість чи мітка часу (2:27, 07:122:05) і нічого більше.
 * Вимагаємо саме двокрапку між цифрами — інакше під роздачу потрапили б
 * номери куплетів.
 */
function isNoiseLine(line: string): boolean {
  const s = line.trim()
  if (!s || /\p{L}/u.test(s)) return false
  return /\d[:.]\d/.test(s) && /^[\d\s:.,\-–—/()]+$/.test(s)
}

/** Скільки пробілів лишаємо між акордами, під якими вже немає слів */
const TAIL_GAP = 2
/** Найбільший проміжок усередині рядка самих акордів */
const MAX_GAP = 6

/**
 * Ставить акорди рядка по колонках, але не далі, ніж сягає текст під ним.
 * Ті, що звисають за кінець, шикуються рівно, через пару пробілів.
 */
function tightenChordLine(line: string, textBelow: string): string {
  const tokens = tokensOf(line)
  if (tokens.length === 0) return line
  const limit = textBelow.replace(/\s+$/, '').length

  let out = ''
  for (const t of tokens) {
    if (t.col <= limit) {
      // Під акордом є слово — колонку не чіпаємо, інакше він з'їде зі складу
      if (t.col > out.length) out = out.padEnd(t.col, ' ')
      else if (out.length) out += ' '
    } else {
      // Слів під ним уже немає: підтягуємо до тексту, а далі — рівний крок
      const from = Math.max(out.length ? out.length + TAIL_GAP : 0, limit + TAIL_GAP)
      const gap = out.length ? Math.min(t.col - out.length, MAX_GAP) : 0
      out = out.padEnd(Math.min(from, out.length + Math.max(gap, TAIL_GAP)), ' ')
    }
    out += t.text
  }
  return out
}

/** Рядок самих акордів: залишаємо крок, але не даємо йому розтягтись */
function tightenLoneChordLine(line: string): string {
  const tokens = tokensOf(line)
  if (tokens.length === 0) return line
  let out = ''
  for (const t of tokens) {
    if (!out.length) {
      out = ' '.repeat(Math.min(t.col, MAX_GAP)) + t.text
      continue
    }
    const gap = Math.max(1, Math.min(t.col - out.length, MAX_GAP))
    out += ' '.repeat(gap) + t.text
  }
  return out
}

/** Чи є під рядком акордів справжні слова */
function isLyricLine(line: string): boolean {
  return !isChordishLine(line) && /\p{L}{3,}/u.test(line)
}

/**
 * Головне прибирання тексту «як у файлі».
 * Нічого не переставляє місцями — лише прибирає сміття й зайву порожнечу.
 */
export function tidyRaw(raw: string): string {
  const lines = raw
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, '    ')
    .split('\n')
    .filter((l) => !isNoiseLine(l))

  const out: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (!isChordishLine(line)) {
      out.push(line.replace(/\s+$/, ''))
      continue
    }
    const below = lines[i + 1]
    out.push(below !== undefined && isLyricLine(below)
      ? tightenChordLine(line, below)
      : tightenLoneChordLine(line))
  }

  return out
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')   // три й більше порожніх рядків нічого не додають
    .replace(/[ \t]+$/gm, '')
    .trim()
}

/**
 * Те саме для тексту у форматі ChordPro: там позицію акорду задає його місце
 * серед складів, тож довгі пробіли — просто сміття, що розганяє рядок.
 */
export function tidyChordPro(body: string): string {
  return body
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((l) => !isNoiseLine(l.replace(/\[[^\]]*\]/g, '')))
    .map((line) => line
      // хвіст із самих пробілів між акордами після кінця слів
      .replace(/ {3,}(?=\[)/g, '  ')
      .replace(/\s+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Чи варто щось прибирати — щоб не переписувати пісню без потреби */
export function needsTidy(raw: string): boolean {
  return tidyRaw(raw) !== raw.replace(/\r\n?/g, '\n').trim()
}

export { isNoiseLine, isChordToken }
