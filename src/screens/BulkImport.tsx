import { useMemo, useRef, useState } from 'react'
import type { Song } from '../types'
import { useStore } from '../store'
import { newId, splitIntoSections } from '../chordpro/parse'
import { tidyRaw } from '../chordpro/tidy'
import { readSongFile as parseFile, isSupported } from '../import/files'
import { matchFile } from '../import/matchFiles'
import { saveSongFile } from '../storage/files'
import { personalFileKey, uploadSongFile, MAX_CLOUD_FILE } from '../storage/cloudFiles'
import { TopBar, BackButton, Button } from '../components/ui'

/**
 * Гуртове завантаження файлів.
 *
 * Один за одним додавати два десятки чартів — робота на вечір, тож тут
 * файли кидаються купою: застосунок сам знаходить, до якої пісні кожен
 * належить, і лишається тільки переглянути й підтвердити.
 */

type Action = 'personal' | 'shared' | 'new' | 'skip'

interface Row {
  file: File
  action: Action
  /** До якої пісні чіпляти — для «мого файлу» і «спільного оригіналу» */
  songId: string | null
  /** Назва для нової пісні */
  title: string
  /** Наскільки впевнено файл ліг на пісню — щоб показати сумнівні */
  score: number
  state: 'wait' | 'busy' | 'done' | 'error'
  note: string
}

const ACTION_LABEL: Record<Action, string> = {
  personal: 'Мій файл',
  shared: 'Для всіх',
  new: 'Нова пісня',
  skip: 'Пропустити',
}

export default function BulkImport({ onDone }: { onDone(): void }) {
  const { data, me, meId, upsertSong, setPersonal } = useStore()
  const input = useRef<HTMLInputElement>(null)
  const [rows, setRows] = useState<Row[]>([])
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState('')
  const [done, setDone] = useState<{ ok: number; failed: number } | null>(null)

  const candidates = useMemo(
    () => data.songs.map((s) => ({ id: s.id, title: s.title })),
    [data.songs],
  )

  const take = (files: File[]) => {
    const next: Row[] = []
    for (const file of files) {
      if (!isSupported(file.name) && !file.type.startsWith('image/')) {
        next.push({
          file, action: 'skip', songId: null, title: file.name, score: 0,
          state: 'error', note: 'Такий тип файлу застосунок не читає',
        })
        continue
      }
      const match = matchFile(file.name, candidates)
      next.push({
        file,
        // Знайшлася пісня — найчастіше це свій варіант уже наявної;
        // не знайшлася — значить пісня нова
        action: match.song ? 'personal' : 'new',
        songId: match.song?.id ?? null,
        title: match.guessedTitle,
        score: match.score,
        state: 'wait',
        note: '',
      })
    }
    setRows(next)
    setDone(null)
  }

  const patchRow = (i: number, p: Partial<Row>) =>
    setRows((r) => r.map((row, j) => (j === i ? { ...row, ...p } : row)))

  /** Одним рухом перекласти всі зіставлені файли в інший бік */
  const switchMatched = (action: 'personal' | 'shared') =>
    setRows((r) => r.map((row) => (row.songId && row.action !== 'skip' ? { ...row, action } : row)))

  const attach = async (key: string, file: File) => {
    const info = await saveSongFile(key, file)
    if (file.size <= MAX_CLOUD_FILE) {
      void uploadSongFile(key, { ...info, blob: file })
        .catch(() => { /* доправиться при наступному запуску */ })
    }
    return info
  }

  const run = async () => {
    if (!meId) return
    setRunning(true)
    let ok = 0
    let failed = 0

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]
      if (row.action === 'skip' || row.state === 'error') continue
      patchRow(i, { state: 'busy', note: '' })
      setProgress(`${i + 1} з ${rows.length}: ${row.file.name}`)

      try {
        if (row.action === 'new') {
          // Знімки треба ще й розпізнати — це найдовше місце
          const imported = await parseFile(row.file, (p) =>
            setProgress(`${row.file.name}: ${p.stage}`))
          const raw = tidyRaw(imported.text)
          // Акорди з файлу, що каже, де що стоїть, уже над своїми буквами
          const sections = splitIntoSections(imported.chordPro ?? raw)
          if (!sections.length) throw new Error('у файлі не знайшлося тексту пісні')

          const song: Song = {
            id: newId('sg'),
            title: row.title.trim() || imported.title || 'Без назви',
            author: '', originalKey: 'G', tempo: null, timeSignature: '4/4',
            tags: [], youtubeUrl: '', notes: '', raw,
            sections, arrangement: sections.map((s) => s.id),
            createdBy: meId, updatedAt: Date.now(),
            attachment: { name: row.file.name, type: row.file.type, size: row.file.size },
          }
          upsertSong(song)
          await attach(song.id, row.file)
        } else if (row.action === 'shared' && row.songId) {
          const song = data.songs.find((s) => s.id === row.songId)
          if (!song) throw new Error('пісня зникла зі списку')
          const info = await attach(song.id, row.file)
          upsertSong({ ...song, attachment: info, updatedAt: Date.now() })
        } else if (row.action === 'personal' && row.songId && me) {
          const info = await attach(personalFileKey(row.songId, me.id), row.file)
          setPersonal(row.songId, { personalFile: info, layout: null })
        }
        patchRow(i, { state: 'done' })
        ok++
      } catch (e) {
        patchRow(i, { state: 'error', note: e instanceof Error ? e.message : String(e) })
        failed++
      }
    }

    setProgress('')
    setRunning(false)
    setDone({ ok, failed })
  }

  const pending = rows.filter((r) => r.action !== 'skip' && r.state !== 'error').length

  return (
    <div className="min-h-full flex flex-col">
      <TopBar left={<BackButton onClick={onDone} />} title="Гуртове завантаження" />

      <div className="flex-1 px-4 py-5 space-y-4">
        <input
          ref={input}
          type="file"
          multiple
          accept=".pdf,.docx,.txt,.text,.md,.cho,.chopro,.chordpro,.crd,.pro,.onsong,.png,.jpg,.jpeg,.webp,.gif,.bmp,application/pdf,image/*"
          className="hidden"
          onChange={(e) => {
            // Копіюємо ДО очищення поля: FileList живий, і після скидання
            // value він порожніє разом з ним
            const picked = Array.from(e.target.files ?? [])
            e.target.value = ''
            if (picked.length) take(picked)
          }}
        />

        <Button variant="primary" className="w-full" onClick={() => input.current?.click()}>
          {rows.length ? 'Вибрати інші файли' : 'Вибрати файли'}
        </Button>

        {!rows.length && (
          <p className="text-xs text-[var(--text-muted)] leading-relaxed">
            Познач одразу всі файли — PDF, документи, знімки, текст. Застосунок
            сам розкладе їх по піснях за назвами, а що не впізнає — запропонує
            додати як нову пісню.
          </p>
        )}

        {rows.length > 0 && (
          <>
            <div className="flex gap-2">
              <Button variant="chip" className="flex-1" onClick={() => switchMatched('personal')}>
                Усі знайдені — мої
              </Button>
              <Button variant="chip" className="flex-1" onClick={() => switchMatched('shared')}>
                Усі знайдені — для всіх
              </Button>
            </div>

            <div className="space-y-2">
              {rows.map((row, i) => (
                <div key={`${row.file.name}_${i}`}
                  className="rounded-2xl border border-[var(--line)] px-3 py-2.5 space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="truncate flex-1 text-sm">{row.file.name}</span>
                    <span className="shrink-0 text-xs text-[var(--text-faint)]">
                      {row.state === 'done' ? '✓'
                        : row.state === 'busy' ? '…'
                          : row.state === 'error' ? '!' : ''}
                    </span>
                  </div>

                  {row.state === 'error' ? (
                    <div className="text-[11px] text-rose-300">{row.note}</div>
                  ) : (
                    <>
                      <div className="flex flex-wrap gap-1.5">
                        {(['personal', 'shared', 'new', 'skip'] as Action[])
                          .filter((a) => a !== 'personal' && a !== 'shared' ? true : !!row.songId)
                          .map((a) => (
                            <Button key={a} variant="chip" active={row.action === a}
                              className="!px-2.5 !py-1 !text-xs"
                              onClick={() => patchRow(i, { action: a })}>
                              {ACTION_LABEL[a]}
                            </Button>
                          ))}
                      </div>

                      {row.action === 'new' ? (
                        <div className="text-[11px] text-[var(--text-faint)]">
                          Нова пісня: <span className="text-[var(--text)]">{row.title}</span>
                        </div>
                      ) : row.action === 'skip' ? null : (
                        <select
                          value={row.songId ?? ''}
                          onChange={(e) => patchRow(i, { songId: e.target.value })}
                          className="w-full bg-[var(--surface-1)] border border-[var(--line)]
                                     rounded-xl px-2.5 py-1.5 text-xs text-[var(--text)]"
                        >
                          {data.songs.map((s) => (
                            <option key={s.id} value={s.id}>{s.title || 'Без назви'}</option>
                          ))}
                        </select>
                      )}

                      {/* Слабкий збіг варто переглянути очима, а не вірити на слово */}
                      {row.songId && row.score < 0.85 && row.action !== 'skip' && (
                        <div className="text-[11px] text-amber-300/80">
                          Збіг за назвою неточний — перевір, чи та пісня
                        </div>
                      )}
                    </>
                  )}
                </div>
              ))}
            </div>

            {progress && (
              <div className="text-xs text-[var(--accent)]">{progress}</div>
            )}

            {done && (
              <div className="text-xs text-[var(--text-muted)]">
                Готово: {done.ok} {done.failed ? `· не вийшло: ${done.failed}` : ''}
              </div>
            )}

            <Button variant="primary" className="w-full" disabled={running || !pending}
              onClick={() => void run()}>
              {running ? 'Завантажую…' : `Застосувати (${pending})`}
            </Button>

            <p className="text-[11px] text-[var(--text-faint)] leading-relaxed">
              «Мій файл» бачиш тільки ти — пісня відкриється саме ним.
              «Для всіх» стає спільним оригіналом пісні.
              Знімки розпізнаються довше за решту, тож не закривай екран.
            </p>
          </>
        )}
      </div>
    </div>
  )
}
