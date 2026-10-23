import { useEffect, useRef } from 'react'
import type { RefObject } from 'react'

/**
 * Перетягування акорду пальцем у режимі правки.
 *
 * Затиснув акорд — він «відклеюється» й іде за пальцем над рядком, а буква,
 * над якою він стане, підсвічується. Відпустив — акорд переїжджає туди.
 * Тап, як і раніше, відкриває меню акорду. Прокрутку не відбираємо: якщо
 * палець рушив раніше, ніж спрацювало затискання, це звичайне гортання.
 */

/** Скільки тримати палець, щоб акорд відклеївся */
const HOLD_MS = 350
/** Наскільки палець може здригнутись, поки тримає, — пікселів */
const SLOP = 8

/** Куди перетягнули акорд: рядок секції, номер акорду в ньому і нова позиція в тексті */
export interface ChordMove {
  sectionId: string
  line: number
  index: number
  /** Позиція в тексті рядка (без міток акордів); довжина тексту — після нього */
  to: number
}

interface Char {
  left: number
  right: number
  top: number
  bottom: number
  pos: number
}

interface Row {
  top: number
  bottom: number
  chars: Char[]
}

/** Букви рядка пісні з їхніми позиціями в тексті — без акордів і заповнювачів */
function lineLayout(line: Element): { rows: Row[]; length: number } {
  const chars: Char[] = []
  let pos = 0
  const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement?.closest('.chord')) continue
    const text = node.textContent ?? ''
    for (let k = 0; k < text.length; k++) {
      if (text[k] === '​') continue
      const range = document.createRange()
      range.setStart(node, k)
      range.setEnd(node, k + 1)
      const b = range.getBoundingClientRect()
      chars.push({ left: b.left, right: b.right, top: b.top, bottom: b.bottom, pos })
      pos += 1
    }
  }
  // Рядок пісні на вузькому екрані переноситься — ділимо на видимі рядки
  const rows: Row[] = []
  for (const c of chars) {
    const row = rows.find((r) => Math.abs(r.top - c.top) < 3)
    if (row) row.chars.push(c)
    else rows.push({ top: c.top, bottom: c.bottom, chars: [c] })
  }
  rows.sort((a, b) => a.top - b.top)
  for (const r of rows) r.chars.sort((a, b) => a.left - b.left)
  return { rows, length: pos }
}

interface Drag {
  chord: HTMLElement
  spot: { sectionId: string; line: number; index: number; pos: number }
  rows: Row[]
  length: number
  /** Де палець відносно лівого краю акорду і верху рядка тексту під ним */
  grabX: number
  grabY: number
  chordHeight: number
  ghost: HTMLElement
  marker: HTMLElement
  target: number
}

/** Над якою буквою стане акорд, якщо його лівий край тут */
function targetAt(drag: Drag, x: number, y: number): { pos: number; row: Row; box: { left: number; right: number } } {
  const wantTop = y - drag.grabY
  const row = drag.rows.reduce((best, r) => (Math.abs(r.top - wantTop) < Math.abs(best.top - wantTop) ? r : best))
  const left = x - drag.grabX
  const last = row.chars[row.chars.length - 1]
  const isLastRow = row === drag.rows[drag.rows.length - 1]
  // За кінцем останнього рядка — акорд звисає після тексту
  if (isLastRow && left >= last.right) {
    return { pos: drag.length, row, box: { left: last.right + 2, right: last.right + 8 } }
  }
  const hit = row.chars.find((c) => left < c.right) ?? last
  return { pos: hit.pos, row, box: { left: hit.left, right: hit.right } }
}

function place(drag: Drag, x: number, y: number) {
  const { pos, row, box } = targetAt(drag, x, y)
  drag.target = pos
  drag.ghost.style.transform = `translate(${x - drag.grabX}px, ${row.top - drag.chordHeight - 2}px)`
  drag.marker.style.transform = `translate(${box.left}px, ${row.top}px)`
  drag.marker.style.width = `${Math.max(4, box.right - box.left)}px`
  drag.marker.style.height = `${row.bottom - row.top}px`
}

export function useChordDrag(root: RefObject<HTMLElement | null>, onMove: ((move: ChordMove) => void) | undefined) {
  // Свіжий обробник без перепідписки на події
  const handler = useRef(onMove)
  useEffect(() => { handler.current = onMove }, [onMove])
  const enabled = !!onMove

  useEffect(() => {
    const el = root.current
    if (!el || !enabled) return

    let pending: { chord: HTMLElement; x: number; y: number; timer: number; mouse: boolean } | null = null
    let drag: Drag | null = null

    const start = (chord: HTMLElement, x: number, y: number) => {
      const line = chord.closest<HTMLElement>('.lyric-line')
      if (!line) return
      const { rows, length } = lineLayout(line)
      if (!rows.length) return
      const c = chord.getBoundingClientRect()
      // Рядок тексту — той, що одразу під акордом
      const below = rows.find((r) => r.top >= c.bottom - 3) ?? rows[rows.length - 1]

      const ghost = document.createElement('div')
      ghost.className = 'chord-ghost'
      ghost.textContent = chord.textContent
      ghost.style.font = getComputedStyle(chord).font
      const marker = document.createElement('div')
      marker.className = 'chord-drop'
      document.body.append(marker, ghost)

      drag = {
        chord,
        spot: {
          sectionId: line.dataset.section ?? '',
          line: Number(line.dataset.line),
          index: Number(chord.dataset.chordNo),
          pos: Number(chord.dataset.pos),
        },
        rows, length,
        grabX: x - c.left,
        grabY: y - below.top,
        chordHeight: c.height,
        ghost, marker,
        target: Number(chord.dataset.pos),
      }
      chord.classList.add('chord-dragging')
      // Легкий відгук, що акорд «у руці» (Android; iPhone вібрації сторінкам не дає)
      if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(10)
      place(drag, x, y)
    }

    /** Після перетягування браузер ще надішле «клік» — він не має відкрити меню */
    const swallowClick = () => {
      const stop = (e: Event) => { e.stopPropagation(); e.preventDefault() }
      window.addEventListener('click', stop, { capture: true, once: true })
      window.setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 400)
    }

    const finish = (commit: boolean) => {
      if (pending) { window.clearTimeout(pending.timer); pending = null }
      if (!drag) return
      const d = drag
      drag = null
      d.ghost.remove()
      d.marker.remove()
      d.chord.classList.remove('chord-dragging')
      swallowClick()
      if (commit && d.target !== d.spot.pos && d.spot.sectionId) {
        handler.current?.({ sectionId: d.spot.sectionId, line: d.spot.line, index: d.spot.index, to: d.target })
      }
    }

    const chordOf = (target: EventTarget | null) =>
      (target as Element | null)?.closest?.<HTMLElement>('.editable-chord') ?? null

    // ── Палець ──
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) { finish(false); return }
      const chord = chordOf(e.target)
      if (!chord) return
      const t = e.touches[0]
      const timer = window.setTimeout(() => {
        if (pending) start(pending.chord, pending.x, pending.y)
        pending = null
      }, HOLD_MS)
      pending = { chord, x: t.clientX, y: t.clientY, timer, mouse: false }
    }
    const onTouchMove = (e: TouchEvent) => {
      const t = e.touches[0]
      if (drag) {
        e.preventDefault() // акорд у руці — сторінка не гортається
        place(drag, t.clientX, t.clientY)
        return
      }
      // Рушив раніше, ніж затиснув, — це гортання, не перетягування
      if (pending && Math.hypot(t.clientX - pending.x, t.clientY - pending.y) > SLOP) {
        window.clearTimeout(pending.timer)
        pending = null
      }
    }
    const onTouchEnd = () => finish(true)
    const onTouchCancel = () => finish(false)

    // ── Миша: тягнути можна одразу, без затискання ──
    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return
      const chord = chordOf(e.target)
      if (!chord) return
      pending = { chord, x: e.clientX, y: e.clientY, timer: 0, mouse: true }
    }
    const onMouseMove = (e: MouseEvent) => {
      if (drag) { place(drag, e.clientX, e.clientY); return }
      if (pending?.mouse && Math.hypot(e.clientX - pending.x, e.clientY - pending.y) > 4) {
        const p = pending
        pending = null
        start(p.chord, p.x, p.y)
        if (drag) place(drag, e.clientX, e.clientY)
      }
    }
    const onMouseUp = () => {
      if (pending?.mouse) pending = null
      if (drag) finish(true)
    }
    // Довге натискання на Android відкриває контекстне меню — над акордом воно зайве
    const onContextMenu = (e: Event) => { if (chordOf(e.target)) e.preventDefault() }

    el.addEventListener('touchstart', onTouchStart, { passive: true })
    el.addEventListener('touchmove', onTouchMove, { passive: false })
    el.addEventListener('touchend', onTouchEnd)
    el.addEventListener('touchcancel', onTouchCancel)
    el.addEventListener('mousedown', onMouseDown)
    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
    el.addEventListener('contextmenu', onContextMenu)
    return () => {
      finish(false)
      el.removeEventListener('touchstart', onTouchStart)
      el.removeEventListener('touchmove', onTouchMove)
      el.removeEventListener('touchend', onTouchEnd)
      el.removeEventListener('touchcancel', onTouchCancel)
      el.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
      el.removeEventListener('contextmenu', onContextMenu)
    }
  }, [root, enabled])
}
