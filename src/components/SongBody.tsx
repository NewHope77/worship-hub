import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import type { ReactNode } from 'react'
import type { Section, ViewMode } from '../types'
import { SECTION_KINDS } from '../types'
import { parseBody, lineHasChords } from '../chordpro/parse'
import { transposeChord } from '../chordpro/transpose'
import { useChordDrag } from './useChordDrag'
import type { ChordMove } from './useChordDrag'

export interface ChordSpot {
  sectionId: string
  line: number
  /** Порядковий номер акорду в рядку; -1 — коли акорду ще немає */
  index: number
  /** Позиція символу в тексті — потрібна, щоб вставити акорд саме сюди */
  textPos: number
  chord: string
}

/** Шматок рядка: частина слова (з акордом чи без) або пробіл між словами */
interface Atom {
  space: boolean
  text: string
  chord: string | null
  /** Порядковий номер акорду в рядку; -1 — коли акорду немає */
  chordNo: number
  /** Позиція в тексті рядка — щоб вставити акорд саме сюди */
  pos: number
}

interface Props {
  sections: Section[]
  /** Порядок секцій; елементи можуть повторюватись */
  arrangement: string[]
  view: ViewMode
  transpose: number
  targetKey: string
  fontSize: number
  /** Дві колонки замість однієї */
  columns?: number
  /** Увімкнено правку акордів — тоді по них можна тицяти */
  editing?: boolean
  onPickChord?(spot: ChordSpot): void
  /** Акорд затиснули й перетягнули на іншу букву рядка */
  onMoveChord?(move: ChordMove): void
}

function SectionHeading({ section, repeat }: { section: Section; repeat: number | null }) {
  const meta = SECTION_KINDS[section.kind]
  return (
    <div className="flex items-center gap-2 mt-6 mb-2 first:mt-0">
      <span className={`section-badge text-[11px] font-bold uppercase tracking-widest px-2 py-0.5 rounded border ${meta.color} bg-[var(--surface-1)]`}>
        {section.label || meta.label}
      </span>
      {repeat !== null && (
        <span className="text-[11px] text-[var(--text-faint)]">×{repeat}</span>
      )}
      <span className="flex-1 h-px bg-[var(--surface-2)]" />
    </div>
  )
}

/** Текст + акорди над словами; `chordsOnly` ховає текст, лишаючи акорди на місцях */
function ChordedSection({ body, transpose, targetKey, showChords, chordsOnly, sectionId, editing, onPickChord }: {
  body: string; transpose: number; targetKey: string; showChords: boolean; chordsOnly?: boolean
  sectionId?: string; editing?: boolean; onPickChord?(spot: ChordSpot): void
}) {
  const lines = useMemo(() => parseBody(body), [body])
  return (
    <div className={`${showChords ? 'chord-line' : 'leading-relaxed'}${chordsOnly ? ' chords-only' : ''}`}>
      {lines.map((line, i) => {
        if (line.length === 1 && line[0].chord === null && !line[0].text.trim()) {
          return <div key={i} className="h-3" />
        }
        // Рядок лише з акордів (напр. вступ) — показуємо як сітку
        const onlyChords = lineHasChords(line) && line.every((t) => !t.text.trim())
        if (onlyChords) {
          if (!showChords) return null
          // Рядок самих акордів (вступ, програш) — рівним рядком, не «сходинками»
          return (
            <div key={i} className="flex flex-wrap gap-x-5 gap-y-0.5 font-mono font-bold text-[var(--accent)] text-[0.92em] leading-relaxed">
              {line.map((t, j) => t.chord && (
                <span key={j}>{transposeChord(t.chord, transpose, targetKey)}</span>
              ))}
            </div>
          )
        }
        // У режимі самих акордів рядок без жодного акорду не потрібен зовсім,
        // інакше від нього лишалася б порожня смуга
        if (chordsOnly && !lineHasChords(line)) return null

        // Текст вимкнено: акорди збираються компактно зліва, але розбивка
        // по рядках лишається — інакше вони розповзались би по всій ширині,
        // повторюючи довжину невидимих слів
        if (chordsOnly) {
          return (
            <div key={i} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 leading-relaxed">
              {line.map((t, j) => t.chord && (
                <span key={j} className="font-mono font-bold text-[var(--accent)]">
                  {transposeChord(t.chord, transpose, targetKey)}
                </span>
              ))}
            </div>
          )
        }

        /*
         * Рядок ділимо на слова. Акорд тепер стоїть рівно над тією буквою,
         * що в джерелі, — часто посеред слова. А на вузькому екрані телефона
         * браузер дозволяє собі розрив прямо біля шматка з акордом, і слово
         * рвалось навпіл: «Сла» на одному рядку, «ва» з акордом — на іншому.
         * Тому частини одного слова тримаються разом, а переноситься рядок
         * лише на пробілах — і акорд їде на новий рядок разом зі своїм складом.
         */
        const atoms: Atom[] = []
        let chordNo = -1
        let offset = 0
        for (const t of line) {
          if (t.chord) chordNo += 1
          const no = t.chord ? chordNo : -1
          const parts = t.text.split(/(\s+)/).filter((part) => part !== '')
          // Акорд без тексту під ним — звисає в кінці рядка
          if (parts.length === 0) {
            atoms.push({ space: false, text: '', chord: t.chord, chordNo: no, pos: offset })
          }
          parts.forEach((part, k) => {
            atoms.push({
              space: /^\s+$/.test(part), text: part,
              chord: k === 0 ? t.chord : null,
              chordNo: k === 0 ? no : -1,
              pos: offset,
            })
            offset += part.length
          })
        }

        const pickAt = (a: Atom) => (editing && onPickChord && sectionId
          ? () => onPickChord({
              sectionId, line: i, index: a.chordNo, textPos: a.pos, chord: a.chord ?? '',
            })
          : undefined)

        const piece = (a: Atom, key: string) => {
          if (!showChords || !a.chord) {
            return (
              <span key={key} onClick={pickAt(a)}
                className={`chord-slot--plain${editing ? ' editable-text' : ''}`}>
                {a.text}
              </span>
            )
          }
          return (
            <span key={key} className="chord-slot">
              <span className={`chord${editing ? ' editable-chord' : ''}`} onClick={pickAt(a)}
                data-chord-no={editing ? a.chordNo : undefined} data-pos={editing ? a.pos : undefined}>
                {transposeChord(a.chord, transpose, targetKey)}
              </span>
              {/*
                * Під звислим акордом тексту немає, і без заповнювача колонка
                * була б заввишки з сам акорд: вирівнювання по низу опускало б
                * його на рівень слів, і він прилипав до сусіднього слова
                * («всюG/H»). Пробіл нульової ширини тримає висоту рядка тексту.
                */}
              <span onClick={pickAt(a)} className={editing ? 'editable-text' : undefined}>{a.text || '​'}</span>
            </span>
          )
        }

        const out: ReactNode[] = []
        let word: Atom[] = []
        const flush = () => {
          if (!word.length) return
          const w = word
          out.push(
            <span key={`w${out.length}`} className="chord-word">
              {w.map((a, k) => piece(a, `p${k}`))}
            </span>,
          )
          word = []
        }
        for (const a of atoms) {
          if (a.space && showChords && a.chord) {
            // Акорд над пробілом стоїть над самим пробілом, як на holychords,
            // а переноситься разом з наступним словом — йому він і належить
            flush()
            word.push(a)
            continue
          }
          if (!a.space) { word.push(a); continue }
          flush()
          out.push(
            <span key={`s${out.length}`} onClick={pickAt(a)}
              className={`chord-space${editing ? ' editable-text' : ''}`}>
              {a.text}
            </span>,
          )
        }
        flush()

        return (
          <div key={i} className="whitespace-pre-wrap lyric-line"
            data-section={editing ? sectionId : undefined} data-line={editing ? i : undefined}>
            {out}
          </div>
        )
      })}
    </div>
  )
}

/** Найменший просвіт між сусідніми акордами — частка кегля акорду */
const CHORD_GAP = 0.5

/**
 * Розсуває акорди одного рядка пісні. Повертає false, коли якесь слово
 * довелося перенести на новий рядок: тоді все, що після нього, лягло
 * інакше, і рядок треба пройти ще раз.
 */
function spreadLine(row: Element, slots: HTMLElement[], gap: number): boolean {
  for (const slot of slots) {
    slot.style.marginLeft = ''
    ;(slot.firstElementChild as HTMLElement).style.left = ''
  }
  const edge = row.getBoundingClientRect().right
  let prev: DOMRect | null = null
  const sameRow = (r: DOMRect) => prev !== null && Math.abs(r.top - prev.top) < 2

  for (const slot of slots) {
    const chord = slot.firstElementChild as HTMLElement
    const word = slot.closest('.chord-word') ?? slot
    const canBreak = !word.classList.contains('chord-break')
    let r = chord.getBoundingClientRect()

    // Наліз би на попередній акорд — відсуваємо свій склад рівно настільки
    if (prev && sameRow(r) && r.left < prev.right + gap) {
      slot.style.marginLeft = `${prev.right + gap - r.left}px`
      r = chord.getBoundingClientRect()
      // Відсунуте слово не вмістилось і з'їхало нижче. Переносимо його
      // явно: без відступу воно вмістилося б назад, і так по колу
      if (!sameRow(r) && canBreak) {
        word.classList.add('chord-break')
        return false
      }
    }

    // Акорд біля правого краю зсуваємо вліво, а якщо там тісно від
    // попереднього — слово разом з акордом іде на новий рядок
    if (r.right > edge + 0.5) {
      const shift = r.right - edge
      if (!prev || !sameRow(r) || r.left - shift >= prev.right + gap) {
        chord.style.left = `${-shift}px`
        r = chord.getBoundingClientRect()
      } else if (canBreak) {
        word.classList.add('chord-break')
        return false
      }
    }
    prev = r
  }
  return true
}

/*
 * Як на holychords: акорд нависає над текстом і не розсуває слова, тож
 * рядок читається суцільно. Текст розсувається лише там, де акорд інакше
 * наліз би на попередній, а акорд не виходить за правий край екрана.
 * Рахується після розкладки, бо ширину акордів і слів на конкретному
 * телефоні знає тільки браузер.
 */
function spreadChords(root: HTMLElement) {
  root.querySelectorAll('.chord-break').forEach((el) => el.classList.remove('chord-break'))
  const slots = [...root.querySelectorAll<HTMLElement>('.chord-slot')]
  if (!slots.length) return

  const gap = parseFloat(getComputedStyle(slots[0].firstElementChild as HTMLElement).fontSize) * CHORD_GAP
  const lines = new Map<Element, HTMLElement[]>()
  for (const slot of slots) {
    const row = slot.closest('.lyric-line')
    if (!row) continue
    const list = lines.get(row)
    if (list) list.push(slot)
    else lines.set(row, [slot])
  }
  // Кожен прохід або завершує рядок, або переносить ще одне слово,
  // тож проходів не більше, ніж акордів у рядку
  for (const [row, list] of lines) {
    for (let pass = 0; pass <= list.length && !spreadLine(row, list, gap); pass++) { /* ще прохід */ }
  }
}

export default function SongBody({
  sections, arrangement, view, transpose, targetKey, fontSize, columns, editing, onPickChord, onMoveChord,
}: Props) {
  const root = useRef<HTMLDivElement>(null)
  useChordDrag(root, editing ? onMoveChord : undefined)

  useLayoutEffect(() => {
    if (root.current) spreadChords(root.current)
  }, [sections, arrangement, view, transpose, targetKey, fontSize, columns, editing])

  // Поворот телефона, інша ширина панелі, догружений шрифт — розкладка інша
  useEffect(() => {
    const el = root.current
    if (!el) return
    let width = el.clientWidth
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width) return
      width = el.clientWidth
      spreadChords(el)
    })
    observer.observe(el)
    void document.fonts?.ready.then(() => { if (root.current) spreadChords(root.current) })
    return () => observer.disconnect()
  }, [])

  const byId = useMemo(() => new Map(sections.map((s) => [s.id, s])), [sections])
  const order = arrangement.length ? arrangement : sections.map((s) => s.id)

  // Повтори підряд однієї секції показуємо як «×2» замість дублювання
  const items: { section: Section; repeat: number | null }[] = []
  for (const id of order) {
    const section = byId.get(id)
    if (!section) continue
    const last = items[items.length - 1]
    if (last && last.section.id === id) {
      last.repeat = (last.repeat ?? 1) + 1
      continue
    }
    items.push({ section, repeat: null })
  }

  return (
    <div ref={root} style={{ fontSize }} className={`pb-8${columns === 2 ? ' two-columns' : ''}`}>
      {items.map(({ section, repeat }, i) => (
        <section key={`${section.id}_${i}`}>
          <SectionHeading section={section} repeat={repeat} />
          <ChordedSection
            body={section.body}
            transpose={transpose}
            targetKey={targetKey}
            showChords={view !== 'text'}
            chordsOnly={view === 'grid'}
            sectionId={section.id}
            editing={editing}
            onPickChord={onPickChord}
          />
        </section>
      ))}
    </div>
  )
}
