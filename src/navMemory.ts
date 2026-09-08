/**
 * Пам'ять про відкритий екран.
 *
 * Жест «потягнути згори» оновлює сторінку — і застосунок починався б
 * заново, зі списку пісень. Тут запам'ятовується, що було відкрито і на
 * якому місці зупинилось читання, щоб після оновлення все лишилось як є.
 *
 * Тримаємо в sessionStorage: це пам'ять одного запуску, а не назавжди —
 * закрив застосунок, наступного разу відкриється з початку, як і личить.
 */

const ROUTE_KEY = 'worship-hub:nav'
const SCROLL_KEY = 'worship-hub:scroll'

interface Saved<T> {
  stack: T[]
  tab: string
}

export function rememberRoute<T>(stack: T[], tab: string): void {
  try {
    sessionStorage.setItem(ROUTE_KEY, JSON.stringify({ stack, tab }))
  } catch {
    /* приватний режим або повне сховище — просто відкриємось з початку */
  }
}

export function recallRoute<T>(): Saved<T> | null {
  try {
    const raw = sessionStorage.getItem(ROUTE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<Saved<T>>
    if (!Array.isArray(parsed.stack) || !parsed.stack.length) return null
    return { stack: parsed.stack, tab: typeof parsed.tab === 'string' ? parsed.tab : 'songs' }
  } catch {
    return null
  }
}

/** Місце, на якому зупинилось читання конкретної пісні */
export function rememberScroll(key: string, top: number): void {
  try {
    const all = readScrolls()
    all[key] = Math.round(top)
    sessionStorage.setItem(SCROLL_KEY, JSON.stringify(all))
  } catch {
    /* не критично — просто почнемо згори */
  }
}

export function recallScroll(key: string): number {
  return readScrolls()[key] ?? 0
}

function readScrolls(): Record<string, number> {
  try {
    const raw = sessionStorage.getItem(SCROLL_KEY)
    return raw ? (JSON.parse(raw) as Record<string, number>) : {}
  } catch {
    return {}
  }
}
