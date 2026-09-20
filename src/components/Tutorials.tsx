import { useMemo, useState } from 'react'
import type { InstrumentId, Song, Tutorial } from '../types'
import { INSTRUMENTS } from '../types'
import { useStore } from '../store'
import { newId } from '../chordpro/parse'
import {
  tutorialQuery, youtubeSearchUrl, originalQuery, looksLikeVideoLink, linkLabel,
  searchTarget, needsOriginal, findOriginalQuery,
} from '../tutorials'
import { Button, instrumentKey } from './ui'

/**
 * Розбори партій до пісні.
 *
 * Кожен музикант відкриває свій інструмент і вчить свою партію. Знайдене
 * відео зберігається в пісні, тож наступного разу шукати вже нікому не
 * треба — воно чекає на решту групи.
 */
export default function Tutorials({ song, onSave }: { song: Song; onSave(next: Song): void }) {
  const { me, meId, t } = useStore()
  const [adding, setAdding] = useState<InstrumentId | null>(null)
  const [draft, setDraft] = useState('')
  const [showAll, setShowAll] = useState(false)
  const [error, setError] = useState('')

  const tutorials = useMemo(() => song.tutorials ?? [], [song.tutorials])

  // Свої інструменти — першими: музикант прийшов сюди по свою партію
  const ordered = useMemo(() => {
    const mine = me?.instruments ?? []
    const isMine = (id: InstrumentId) => mine.includes(id)
    return [...INSTRUMENTS].sort((a, b) => Number(isMine(b.id)) - Number(isMine(a.id)))
  }, [me])

  const shown = showAll ? ordered : ordered.filter(
    (i) => me?.instruments.includes(i.id) || tutorials.some((x) => x.instrument === i.id),
  )

  const open = (url: string) => window.open(url, '_blank', 'noopener,noreferrer')

  const add = (instrument: InstrumentId) => {
    const url = draft.trim()
    if (!looksLikeVideoLink(url)) {
      setError('Встав посилання цілком — разом із https://')
      return
    }
    const next: Tutorial = { id: newId('tut'), instrument, url, note: '', addedBy: meId ?? '' }
    onSave({ ...song, tutorials: [...tutorials, next], updatedAt: Date.now() })
    setDraft('')
    setAdding(null)
    setError('')
  }

  const remove = (id: string) =>
    onSave({ ...song, tutorials: tutorials.filter((x) => x.id !== id), updatedAt: Date.now() })

  /** Вставити з буфера — на телефоні це найшвидший шлях */
  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText()
      if (text.trim()) { setDraft(text.trim()); setError('') }
    } catch {
      setError('Телефон не дав доступ до буфера — встав посилання вручну')
    }
  }

  return (
    <div className="space-y-3">
      {/*
        Без оригіналу пошук веде на переклад, а розборів до перекладу не
        буває — тому про це варто сказати просто в панелі.
      */}
      {needsOriginal(song) && (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/[0.08] px-3 py-2.5">
          <div className="text-sm font-semibold text-[var(--accent)] mb-1">
            Оригінал пісні не вказано
          </div>
          <p className="text-[11px] text-[var(--text-muted)] leading-relaxed mb-2">
            Розбори знімають до англомовного оригіналу. Знайди, як пісня
            зветься в оригіналі, і впиши це в пісню — тоді пошук
            наводитиметься точно.
          </p>
          <Button variant="chip" className="w-full !text-xs"
            onClick={() => open(youtubeSearchUrl(findOriginalQuery(song)))}>
            🔍 Знайти оригінал пісні
          </Button>
        </div>
      )}

      <div>
        <div className="text-xs font-medium text-[var(--text-muted)] mb-1">
          Шукаємо за: <span className="text-[var(--text)]">
            {[searchTarget(song).artist, searchTarget(song).title].filter(Boolean).join(' — ')}
          </span>
        </div>
        <Button
          className="w-full !justify-between"
          onClick={() => open(song.youtubeUrl?.trim()
            ? song.youtubeUrl
            : youtubeSearchUrl(originalQuery(song)))}
        >
          <span>{song.youtubeUrl?.trim() ? '▶️ Послухати оригінал' : '🔍 Знайти оригінал'}</span>
          <span className="text-[var(--text-faint)] text-sm">→</span>
        </Button>
      </div>

      {shown.map((instrument) => {
        const found = tutorials.filter((x) => x.instrument === instrument.id)
        const isMine = me?.instruments.includes(instrument.id)
        return (
          <div
            key={instrument.id}
            className={`rounded-2xl border px-3 py-2.5 space-y-2 ${
              isMine ? 'border-[var(--accent)]/40 bg-[var(--accent)]/[0.06]' : 'border-[var(--line)]'}`}
          >
            <div className="flex items-center gap-2">
              <span className="text-base leading-none">{instrument.emoji}</span>
              <span className="text-sm font-semibold flex-1">{t(instrumentKey(instrument.id))}</span>
              {isMine && <span className="text-[10px] text-[var(--accent)] font-bold">ТВІЙ</span>}
            </div>

            {found.map((item) => (
              <div key={item.id} className="flex items-center gap-2">
                <button
                  onClick={() => open(item.url)}
                  className="flex-1 min-w-0 text-left px-3 py-2 rounded-xl bg-[var(--surface-3)]
                             hover:bg-[var(--surface-hover)] active:scale-[0.99] transition"
                >
                  <span className="block text-sm truncate">▶️ {item.note || 'Розбір партії'}</span>
                  <span className="block text-[11px] text-[var(--text-faint)] truncate">
                    {linkLabel(item.url)}
                  </span>
                </button>
                <button
                  onClick={() => remove(item.id)}
                  aria-label="Прибрати розбір"
                  className="w-9 h-9 shrink-0 grid place-items-center rounded-xl
                             text-[var(--text-faint)] hover:bg-[var(--surface-hover)] transition"
                >
                  🗑
                </button>
              </div>
            ))}

            {adding === instrument.id ? (
              <div className="space-y-2">
                <input
                  value={draft}
                  autoFocus
                  placeholder="https://youtube.com/…"
                  onChange={(e) => { setDraft(e.target.value); setError('') }}
                  className="w-full bg-[var(--surface-1)] border border-[var(--line)]
                             rounded-xl px-3 py-2 text-sm text-[var(--text)]"
                />
                {error && <div className="text-[11px] text-rose-300">{error}</div>}
                <div className="flex gap-2">
                  <Button variant="chip" className="flex-1 !text-xs" onClick={() => void paste()}>
                    Вставити
                  </Button>
                  <Button variant="primary" className="flex-1 !text-xs" onClick={() => add(instrument.id)}>
                    Зберегти
                  </Button>
                  <Button variant="chip" className="!text-xs"
                    onClick={() => { setAdding(null); setDraft(''); setError('') }}>
                    ✕
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex gap-2">
                <Button
                  variant="chip"
                  className="flex-1 !text-xs"
                  onClick={() => open(youtubeSearchUrl(tutorialQuery(song, instrument.id)))}
                >
                  🔍 Шукати розбір
                </Button>
                <Button variant="chip" className="!text-xs"
                  onClick={() => { setAdding(instrument.id); setDraft(''); setError('') }}>
                  + Посилання
                </Button>
              </div>
            )}
          </div>
        )
      })}

      {!showAll && (
        <button
          onClick={() => setShowAll(true)}
          className="w-full text-xs text-[var(--text-faint)] hover:text-[var(--text)] py-1"
        >
          показати всі інструменти
        </button>
      )}

      <p className="text-[11px] text-[var(--text-faint)] leading-relaxed">
        Пошук відкриває YouTube із готовим запитом: виконавець, назва і слова,
        якими підписують розбір для цього інструмента. Знайшов — збережи
        посилання, і воно з'явиться в усіх.
      </p>
    </div>
  )
}
