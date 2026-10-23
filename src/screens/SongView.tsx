import { useEffect, useMemo, useRef, useState } from 'react'
import type { Song, ViewMode } from '../types'
import { useStore, effectiveView } from '../store'
import { playsInstrument, needsChords } from '../types'
import {
  transposeKey, semitonesBetween, transposeChord, keyOptions, isMinorKey,
} from '../chordpro/transpose'
import SongBody from '../components/SongBody'
import type { ChordSpot } from '../components/SongBody'
import ChordPicker from '../components/ChordPicker'
import ActionSheet from '../components/ActionSheet'
import { moveChord, moveChordTo, replaceChord, removeChord, insertChord } from '../chordpro/editChords'
import RawSong from '../components/RawSong'
import SongFile from '../components/SongFile'
import { transposeRaw, sectionsToRaw } from '../chordpro/rawText'
import { tidyRaw } from '../chordpro/tidy'
import { rememberScroll, recallScroll } from '../navMemory'
import Tutorials from '../components/Tutorials'
import { saveSongFile, deleteSongFile } from '../storage/files'
import { personalFileKey, uploadSongFile, deleteCloudFile, MAX_CLOUD_FILE } from '../storage/cloudFiles'
import { TopBar, BackButton, Button, inputClass } from '../components/ui'

const VIEW_HINT: Record<ViewMode, string> = {
  chords: 'Акорди над словами',
  text:   'Тільки слова, без акордів',
  grid:   'Тільки акорди — стоять там само, де були над складами',
}

/** Два тумблери «текст» і «акорди» вкладаються у три можливі режими */
function toView(showText: boolean, showChords: boolean): ViewMode {
  if (showText && showChords) return 'chords'
  return showText ? 'text' : 'grid'
}

interface Props {
  song: Song
  /** Транспонування, задане сет-листом (перекриває особисте) */
  setlistTranspose?: number | null
  /** Змінити тональність служіння — вона спільна, тож зміна для всіх */
  onSetlistTranspose?(semitones: number): void
  /** Котра пісня зі скількох, коли відкрито із служіння */
  setlistPosition?: { at: number; total: number } | null
  onPrevSong?(): void
  onNextSong?(): void
  onBack(): void
  onEdit(): void
}

export default function SongView({
  song, setlistTranspose = null, onSetlistTranspose, setlistPosition = null,
  onPrevSong, onNextSong, onBack, onEdit,
}: Props) {
  const { prefs, setPrefs, personalFor, setPersonal, me, upsertSong, t } = useStore()
  const personal = personalFor(song.id)
  const [panel, setPanel] = useState<'none' | 'settings' | 'note' | 'tutorials'>('none')
  const [editing, setEditing] = useState(false)
  const [spot, setSpot] = useState<ChordSpot | null>(null)
  const [picking, setPicking] = useState<ChordSpot | null>(null)
  // Повний екран: лишається тільки пісня
  const [immersive, setImmersive] = useState(false)
  /** Кнопки внизу ховаються під час читання й повертаються при русі вгору */
  const [barHidden, setBarHidden] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const myFileInput = useRef<HTMLInputElement>(null)
  const [myFileNote, setMyFileNote] = useState('')

  // Що показувати — залежить від інструмента: барабанщику акорди не потрібні,
  // каподастр має сенс лише на акустиці, метроном — лише барабанщику
  // Акорди має сенс показувати лише тим, хто на них грає
  const chordsOff = !needsChords(me)
  const showsCapo = playsInstrument(me, 'agtr')
  const showsMetronome = playsInstrument(me, 'drums')

  const usingSetlistKey = setlistTranspose !== null
  const transpose = usingSetlistKey ? setlistTranspose : personal.transpose
  const view = chordsOff ? 'text' : effectiveView(personal, prefs)
  const currentKey = transposeKey(song.originalKey, transpose)
  // Каподастр не змінює звучання — тільки аплікатуру: показуємо форму акорду
  const shapeKey = transposeKey(currentKey, -personal.capo)

  /**
   * На весь екран. Крім приховування власних панелей просимо й браузер
   * сховати свої — на Android це прибирає адресний рядок; на iPhone такого
   * дозволу немає, тож там лишається просто наш чистий екран.
   */
  const toggleImmersive = () => {
    const next = !immersive
    setImmersive(next)
    if (next) {
      document.documentElement.requestFullscreen?.().catch(() => { /* браузер відмовив */ })
    } else if (document.fullscreenElement) {
      void document.exitFullscreen?.().catch(() => {})
    }
  }

  // Вихід системним жестом теж має повертати панелі
  useEffect(() => {
    const onChange = () => { if (!document.fullscreenElement) setImmersive(false) }
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  // Не даємо екрану згаснути під час гри
  useEffect(() => {
    let lock: WakeLockSentinel | null = null
    const nav = navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<WakeLockSentinel> } }
    nav.wakeLock?.request('screen').then((l) => { lock = l }).catch(() => { /* не критично */ })
    return () => { void lock?.release().catch(() => {}) }
  }, [])

  /*
   * Свій файл змінює те, з чого пісня відкривається: у кого він є, той
   * бачить одразу його, а не спільний текст. Перемкнутись на спільне
   * можна, і вибір запам'ятовується для цієї пісні окремо.
   */
  const layout = personal.personalFile ? (personal.layout ?? 'file') : prefs.layout

  /** Свій файл робить показ особистою справою — не чіпаємо спільні звички */
  const chooseLayout = (next: 'parsed' | 'original' | 'file') => {
    if (personal.personalFile) setPersonal(song.id, { layout: next })
    else setPrefs({ layout: next })
  }
  /*
   * Свій варіант файлу. Басист читає чарти з тактами й ступенями, а не
   * текст з акордами: він вантажить власний файл, і бачить його лише він.
   * Спільна пісня від цього не змінюється — решта групи читає своє.
   */
  const myFile = personal.personalFile ?? null
  const myFileKey = me ? personalFileKey(song.id, me.id) : null

  // Файл показуємо лише там, де він справді є — інакше режим порожній
  const hasFile = !!song.attachment || !!myFile
  const showFile = layout === 'file' && hasFile
  const showOriginal = layout === 'original' || showFile

  // Прокрутка вниз — читання, кнопки не потрібні; вгору — знову потрібні.
  // Заразом запам'ятовуємо місце: після оновлення сторінки читання має
  // тривати звідти ж, а не з початку пісні.
  const scrollKey = `song:${song.id}:${layout}`

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    let last = el.scrollTop
    const onScroll = () => {
      const now = el.scrollTop
      if (Math.abs(now - last) < 12) return
      setBarHidden(now > last && now > 40)
      rememberScroll(scrollKey, now)
      last = now
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [showFile, showOriginal, scrollKey])

  /*
   * Повертаємось на те саме місце після оновлення сторінки.
   *
   * Одного разу поставити прокрутку мало: текст пісні набуває висоти
   * кількома заходами — поки стануть шрифти й розкладка акордів, — і
   * кожен перерахунок скидає її назад. Тому стежимо саме за висотою
   * вмісту й повертаємо місце щоразу, коли вона змінюється, доки не
   * дістанемось потрібного рядка або доки людина не візьметься гортати.
   */
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const saved = recallScroll(scrollKey)
    // Перемкнулись на іншу пісню служіння — вона має початись згори,
    // а не з того місця, де стояла попередня
    if (!saved) {
      el.scrollTop = 0
      return
    }

    let done = false
    const apply = () => {
      if (done) return
      const room = el.scrollHeight - el.clientHeight
      if (room <= 0) return
      const target = Math.min(saved, room)
      if (Math.abs(el.scrollTop - target) > 2) el.scrollTop = target
      if (room >= saved) done = true
    }

    const stop = () => { done = true }
    el.addEventListener('touchstart', stop, { once: true, passive: true })
    el.addEventListener('wheel', stop, { once: true, passive: true })
    el.addEventListener('pointerdown', stop, { once: true, passive: true })

    const observer = new ResizeObserver(apply)
    observer.observe(el)
    if (el.firstElementChild) observer.observe(el.firstElementChild)
    apply()

    // Довше втручатися не можна — це вже заважало б читати
    const release = setTimeout(() => { done = true; observer.disconnect() }, 2500)

    return () => {
      done = true
      observer.disconnect()
      clearTimeout(release)
      el.removeEventListener('touchstart', stop)
      el.removeEventListener('wheel', stop)
      el.removeEventListener('pointerdown', stop)
    }
  }, [scrollKey])


  // Текст «як у файлі». Для пісень, доданих раніше, збираємо його з секцій.
  // Прибирання робимо на показі, а не в базі: у файлі трапляються службові
  // рядки й акорди, що звисають далеко за кінець рядка — саме через них
  // здається, ніби акорди живуть окремо від слів
  const rawSource = useMemo(
    () => tidyRaw(song.raw?.trim() ? song.raw : sectionsToRaw(song.sections)),
    [song.raw, song.sections],
  )

  const rawShown = useMemo(
    () => transposeRaw(rawSource, transpose - personal.capo,
      personal.capo ? shapeKey : currentKey),
    [rawSource, transpose, personal.capo, shapeKey, currentKey],
  )

  // Розмір тексту залежить від показу: у кожного свій діапазон
  const zoomMin = showOriginal ? 7 : 13
  const zoomMax = showOriginal ? 26 : 30
  const fontSize = showOriginal ? prefs.rawFontSize : prefs.fontSize
  const zoom = (step: number) => {
    const next = Math.max(zoomMin, Math.min(zoomMax, fontSize + step))
    setPrefs(showOriginal ? { rawFontSize: next } : { fontSize: next })
  }

  const capoHint = useMemo(() => {
    if (!prefs.showCapo || personal.capo === 0) return null
    return `каподастр ${personal.capo} → форми в ${shapeKey}`
  }, [prefs.showCapo, personal.capo, shapeKey])

  /**
   * Свій файл: кладемо на пристрій, віддаємо в базу під власним ключем
   * і запам'ятовуємо в особистому — спільної пісні це не торкається.
   */
  const takeMyFile = async (file: File) => {
    if (!myFileKey) return
    if (file.size > MAX_CLOUD_FILE) {
      setMyFileNote('Файл завеликий — до 8 МБ')
      return
    }
    try {
      const info = await saveSongFile(myFileKey, file)
      void uploadSongFile(myFileKey, { ...info, blob: file })
        .catch(() => { /* доправимо, коли відкриє пісню */ })
      // Режим перемикати не треба: пісня зі своїм файлом сама ним і відкриється
      setPersonal(song.id, { personalFile: info, layout: null })
      setMyFileNote('')
    } catch {
      setMyFileNote('Не вдалося зберегти файл')
    }
  }

  const dropMyFile = () => {
    if (myFileKey) {
      void deleteSongFile(myFileKey)
      void deleteCloudFile(myFileKey)
    }
    setPersonal(song.id, { personalFile: undefined, layout: null })
    setMyFileNote('')
  }

  /** Міняє тіло однієї секції — саме там акорди прив'язані до складів */
  const editSection = (sectionId: string, fn: (body: string) => string) => {
    upsertSong({
      ...song,
      sections: song.sections.map((sec) =>
        sec.id === sectionId ? { ...sec, body: fn(sec.body) } : sec,
      ),
    })
  }

  /**
   * На екрані акорди показані в поточній тональності, а зберігаються в
   * оригінальній — тому введене повертаємо назад перед записом.
   */
  const toStored = (shown: string) =>
    transpose === 0 ? shown : transposeChord(shown, -transpose, song.originalKey)

  const shift = (d: number) => {
    if (usingSetlistKey) {
      if (onSetlistTranspose) {
        onSetlistTranspose(Math.max(-11, Math.min(11, (setlistTranspose ?? 0) + d)))
      }
      return
    }
    // Рахуємо від актуального значення, щоб швидкі натискання не губились
    setPersonal(song.id, (cur) => ({
      transpose: Math.max(-11, Math.min(11, cur.transpose + d)),
    }))
  }

  return (
    /*
     * Рівно висота екрана, а не min-height: інакше внутрішній блок
     * розтягується більше за вікно, прокрутка зникає, і кінець пісні
     * лишається під нижньою панеллю — дістати його неможливо.
     */
    <div className="h-[100dvh] flex flex-col overflow-hidden relative">
      {!immersive && (
      <TopBar
        left={<BackButton onClick={onBack} />}
        title={song.title}
        subtitle={
          <span className="flex items-center gap-1.5">
            <span className="text-[var(--accent)] font-semibold">{currentKey}</span>
            {transpose !== 0 && <span>({transpose > 0 ? '+' : ''}{transpose})</span>}
            {usingSetlistKey && <span className="text-sky-400">· тональність сету</span>}
            {showsMetronome ? (
              <span className="text-[var(--accent)]">
                · {personal.metronomeTempo ?? song.tempo ?? '—'} BPM
                · {personal.metronomeSignature || song.timeSignature || '4/4'}
              </span>
            ) : (
              song.tempo && <span>· {song.tempo} BPM</span>
            )}
            {capoHint && <span>· {capoHint}</span>}
          </span>
        }
        right={
          <div className="flex items-center gap-1">
            <button onClick={() => setPanel(panel === 'tutorials' ? 'none' : 'tutorials')}
              aria-label="Розбір партій"
              className={`w-9 h-9 grid place-items-center rounded-full transition ${
                panel === 'tutorials' ? 'bg-amber-500 text-slate-950' : 'hover:bg-[var(--surface-hover)] text-[var(--text)]'}`}>
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="9" />
                <path d="M10 8.5l6 3.5-6 3.5z" fill="currentColor" stroke="none" />
              </svg>
            </button>
            <button onClick={() => setPanel(panel === 'note' ? 'none' : 'note')}
              aria-label="Нотатки"
              className={`w-9 h-9 grid place-items-center rounded-full transition ${
                panel === 'note' ? 'bg-amber-500 text-slate-950' : 'hover:bg-[var(--surface-hover)] text-[var(--text)]'}`}>
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M4 5h16M4 10h16M4 15h10" />
              </svg>
              {personal.note.trim() && panel !== 'note' && (
                <span className="absolute translate-x-3 -translate-y-3 w-2 h-2 rounded-full bg-amber-400" />
              )}
            </button>
            <button onClick={toggleImmersive} aria-label={t('view.fullscreen')}
              className="w-9 h-9 grid place-items-center rounded-full transition
                         hover:bg-[var(--surface-hover)] text-[var(--text)]">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3" />
              </svg>
            </button>
            <button onClick={() => setPanel(panel === 'settings' ? 'none' : 'settings')}
              aria-label="Налаштування"
              className={`w-9 h-9 grid place-items-center rounded-full transition ${
                panel === 'settings' ? 'bg-amber-500 text-slate-950' : 'hover:bg-[var(--surface-hover)] text-[var(--text)]'}`}>
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09A1.65 1.65 0 008 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H2a2 2 0 110-4h.09A1.65 1.65 0 004.6 8a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06A1.65 1.65 0 009 3.6 1.65 1.65 0 0010 2.09V2a2 2 0 114 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06A1.65 1.65 0 0019.4 8v0a1.65 1.65 0 001.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z" />
              </svg>
            </button>
          </div>
        }
      />
      )}

      {/*
        Перемикач пісень служіння. Живе поза прокруткою тексту, тож
        лишається на місці, хоч куди б догортали пісню.
      */}
      {setlistPosition && !immersive && (
        <div className="no-print px-3 pt-2">
          <div className="glass-bar rounded-2xl flex items-center gap-1 px-1 py-1">
            <SetlistStep label="Попередня пісня" onClick={onPrevSong} dir="prev" />
            <div className="flex-1 text-center text-xs text-[var(--text-muted)] font-medium">
              {setlistPosition.at} з {setlistPosition.total}
            </div>
            <SetlistStep label="Наступна пісня" onClick={onNextSong} dir="next" />
          </div>
        </div>
      )}

      {panel === 'settings' && !immersive && (
        /*
          Панель довша за екран, а сам екран нічого не гортає — тож нижні
          налаштування були недосяжні. Гортається тепер сама панель.
        */
        <div className="no-print glass-bar rounded-3xl mx-3 mt-3 px-4 py-4 space-y-4 relative z-20
                        max-h-[calc(100dvh-8rem)] overflow-y-auto">
          <div>
            <div className="text-xs font-medium text-[var(--text-muted)] mb-2">{t('view.show')}</div>
            <div className="flex gap-2">
              {!chordsOff && (
                <Toggle
                  label={t('view.text')}
                  on={view !== 'grid'}
                  // Вимкнути можна лише щось одне — інакше сторінка буде порожня
                  disabled={view === 'text'}
                  onClick={() => setPersonal(song.id, { viewMode: toView(view === 'grid', true) })}
                />
              )}
              {chordsOff && (
                <span className="text-xs text-[var(--text-faint)] py-1.5">
                  {t('view.drummerNote')}
                </span>
              )}
              {!chordsOff && (
                <Toggle
                  label={t('view.chords')}
                  on={view !== 'text'}
                  disabled={view === 'grid'}
                  onClick={() => setPersonal(song.id, { viewMode: toView(true, view === 'text') })}
                />
              )}
              <Button variant="chip" className="ml-auto" onClick={() => setPrefs({ viewMode: view })}
                title="Зробити це типовим для всіх пісень">
                {t('view.byDefault')}
              </Button>
            </div>
            <div className="text-[11px] text-[var(--text-faint)] mt-1.5">{VIEW_HINT[view]}</div>
          </div>

          <div>
            <div className="text-xs font-medium text-[var(--text-muted)] mb-2">{t('view.layout')}</div>
            <div className="flex gap-2">
              <Button variant="chip" active={!showOriginal} className="flex-1"
                onClick={() => chooseLayout('parsed')}>
                {t('view.parsed')}
              </Button>
              <Button variant="chip" active={layout === 'original'} className="flex-1"
                onClick={() => chooseLayout('original')}>
                {t('view.original')}
              </Button>
              {hasFile && (
                <Button variant="chip" active={showFile} className="flex-1"
                  onClick={() => chooseLayout('file')}>
                  {t('view.file')}
                </Button>
              )}
            </div>
            <div className="text-[11px] text-[var(--text-faint)] mt-1.5">
              {showFile
                ? myFile
                  ? 'Твій власний файл — його бачиш тільки ти'
                  : t('view.fileHint')
                : showOriginal
                  ? 'Вигляд, відступи й переноси — як у джерелі, символ у символ'
                  : 'Переноситься під ширину екрана, акорди прив’язані до складів'}
            </div>
          </div>

          {/*
            Свій формат пісні. Комусь потрібні не акорди над словами, а чарт
            із тактами й ступенями — такий файл лишається особистим, як і
            тональність чи нотатки.
          */}
          <div>
            <div className="text-xs font-medium text-[var(--text-muted)] mb-2">Мій файл</div>
            <input
              ref={myFileInput}
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,application/pdf,image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void takeMyFile(file)
              }}
            />
            {myFile ? (
              <>
                <div className="flex items-center gap-2 text-sm mb-2">
                  <span className="truncate flex-1">{myFile.name}</span>
                </div>
                <div className="flex gap-2">
                  <Button className="flex-1" onClick={() => myFileInput.current?.click()}>
                    Замінити
                  </Button>
                  <Button variant="danger" className="flex-1" onClick={dropMyFile}>
                    Прибрати
                  </Button>
                </div>
              </>
            ) : (
              <Button className="w-full" onClick={() => myFileInput.current?.click()}>
                Завантажити свій варіант
              </Button>
            )}
            <div className="text-[11px] text-[var(--text-faint)] mt-1.5">
              {myFileNote || (myFile
                ? 'Ця пісня відкривається твоїм файлом. Решта групи читає спільний текст.'
                : 'Свій формат цієї пісні — чарт, ноти, що завгодно. Бачиш його' +
                  ' тільки ти, решта групи читає спільний текст.')}
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-[var(--text-muted)] mb-2">{t('view.key')}</div>
            <div className="flex items-center gap-2">
              <Button onClick={() => shift(-1)} disabled={usingSetlistKey && !onSetlistTranspose}
                className="w-12 text-lg font-bold" aria-label="Нижче на півтон">−</Button>
              <div className="flex-1 text-center">
                {/*
                  Вибір саме тієї тональності, у якій хочеш бачити пісню.
                  Зсув рахується від оригіналу чарту, а не додається до
                  попереднього — інакше обране й показане розходяться.
                */}
                <select
                  value={currentKey}
                  disabled={usingSetlistKey && !onSetlistTranspose}
                  aria-label={t('view.key')}
                  onChange={(e) => {
                    const next = semitonesBetween(song.originalKey, e.target.value)
                    // У служінні тональність спільна: міняємо її в сеті,
                    // інакше решта групи лишиться в старій
                    if (usingSetlistKey) onSetlistTranspose?.(next)
                    else setPersonal(song.id, { transpose: next })
                  }}
                  className="w-full text-center text-xl font-bold text-[var(--accent)] leading-none
                             bg-transparent outline-none cursor-pointer disabled:cursor-default
                             appearance-none"
                >
                  {keyOptions(isMinorKey(song.originalKey)).map((k) => (
                    <option key={k} value={k} className="bg-[var(--panel)] text-[var(--text)]">{k}</option>
                  ))}
                </select>
                <div className="text-[10px] text-[var(--text-faint)] mt-0.5">
                  {usingSetlistKey
                    ? (onSetlistTranspose ? 'тональність служіння — для всіх' : 'задано сет-листом')
                    : `оригінал ${song.originalKey}`}
                </div>
              </div>
              <Button onClick={() => shift(1)} disabled={usingSetlistKey && !onSetlistTranspose}
                className="w-12 text-lg font-bold" aria-label="Вище на півтон">+</Button>
            </div>
            {!usingSetlistKey && transpose !== 0 && (
              <button onClick={() => setPersonal(song.id, { transpose: 0 })}
                className="w-full text-center text-[11px] text-[var(--text-faint)] hover:text-[var(--text)] mt-2">
                повернути оригінальну тональність ({song.originalKey})
              </button>
            )}
          </div>

          <div className="flex items-center gap-4">
            {showsCapo && (
              <div className="flex-1">
                <div className="text-xs font-medium text-[var(--text-muted)] mb-1.5">
                  {t('view.capo')}: <span className="text-[var(--text)]">{personal.capo || '—'}</span>
                </div>
                <input type="range" min={0} max={7} value={personal.capo} className="w-full accent-amber-500"
                  onChange={(e) => setPersonal(song.id, { capo: +e.target.value })} />
              </div>
            )}
          </div>

          <div>
            <div className="text-xs font-medium text-[var(--text-muted)] mb-2">Екран</div>
            <div className="flex gap-2">
              <Button variant="chip" active={prefs.theme === 'dark'} className="flex-1"
                onClick={() => setPrefs({ theme: 'dark' })}>
                🌙 Темний
              </Button>
              <Button variant="chip" active={prefs.theme === 'light'} className="flex-1"
                onClick={() => setPrefs({ theme: 'light' })}>
                ☀️ Світлий
              </Button>
            </div>
          </div>

          {showsMetronome && (
            <div>
              <div className="text-xs font-medium text-[var(--text-muted)] mb-2">{t('view.metronome')}</div>
              <div className="flex gap-2">
                <div className="flex-1">
                  <div className="text-[11px] text-[var(--text-faint)] mb-1">{t('view.tempo')}</div>
                  <input
                    type="number" inputMode="numeric" min={30} max={260}
                    className={inputClass + ' text-center font-mono'}
                    placeholder={song.tempo ? String(song.tempo) : '—'}
                    value={personal.metronomeTempo ?? ''}
                    onChange={(e) => setPersonal(song.id, {
                      metronomeTempo: e.target.value ? +e.target.value : null,
                    })}
                  />
                </div>
                <div className="flex-1">
                  <div className="text-[11px] text-[var(--text-faint)] mb-1">{t('view.signature')}</div>
                  <select
                    className={inputClass + ' text-center font-mono'}
                    value={personal.metronomeSignature || song.timeSignature || '4/4'}
                    onChange={(e) => setPersonal(song.id, { metronomeSignature: e.target.value })}
                  >
                    {['4/4', '3/4', '6/8', '2/4', '12/8', '5/4', '7/8'].map((t) => (
                      <option key={t} value={t} className="bg-[var(--panel)]">{t}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="text-[11px] text-[var(--text-faint)] mt-1.5">
                Твої значення, окремо від пісні. Порожній темп — береться з пісні
                {song.tempo ? ` (${song.tempo})` : ''}.
              </div>
            </div>
          )}

          <div>
            <div className="text-xs font-medium text-[var(--text-muted)] mb-2">{t('view.columns')}</div>
            <div className="flex gap-2">
              <Button variant="chip" active={prefs.columns !== 2} className="flex-1"
                onClick={() => setPrefs({ columns: 1 })}>
                {t('view.oneColumn')}
              </Button>
              <Button variant="chip" active={prefs.columns === 2} className="flex-1"
                disabled={showOriginal}
                onClick={() => setPrefs({ columns: 2, fontSize: Math.min(prefs.fontSize, 15) })}
                title={showOriginal ? 'Доступно в показі «Розібрано»' : undefined}>
                {t('view.twoColumns')}
              </Button>
            </div>
            <div className="text-[11px] text-[var(--text-faint)] mt-1.5">
              {showOriginal
                ? 'Колонки працюють у показі «Розібрано»'
                : 'Дві колонки вміщають удвічі більше. Якщо рядки ламаються — зменш текст кнопкою A− унизу'}
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-[var(--text-muted)] mb-2">{t('view.chords')}</div>
            <div className="flex gap-2">
              <Button variant="chip" active={editing} className="flex-1"
                disabled={showOriginal}
                onClick={() => { setEditing((e) => !e); setPanel('none') }}
                title={showOriginal ? 'Доступно в показі «Розібрано»' : undefined}>
                {editing ? t('view.editingChords') : t('view.editChords')}
              </Button>
              <Button variant="chip" active={prefs.chordsAccent} className="flex-1"
                onClick={() => setPrefs({ chordsAccent: !prefs.chordsAccent })}>
                {t('view.chordsAccent')}
              </Button>
            </div>
            <div className="text-[11px] text-[var(--text-faint)] mt-1.5">
              {showOriginal
                ? 'Правка акордів працює в показі «Розібрано»'
                : 'Правити може будь-хто з групи, і правку побачать усі. Акцент — окремо: акорди більші, текст тихіший'}
            </div>
          </div>

          <div className="flex gap-2 pt-1">
            <Button onClick={onEdit} className="flex-1">{t('view.editSong')}</Button>
            <Button onClick={() => window.print()}>{t('common.print')}</Button>
          </div>
        </div>
      )}

      {panel === 'tutorials' && !immersive && (
        <div className="no-print glass-bar rounded-3xl mx-3 mt-3 px-4 py-4 relative z-20
                        max-h-[calc(100dvh-8rem)] overflow-y-auto">
          <Tutorials song={song} onSave={upsertSong} />
        </div>
      )}

      {panel === 'note' && !immersive && (
        <div className="no-print glass-bar rounded-3xl mx-3 mt-3 px-4 py-4 space-y-3 relative z-20
                        max-h-[calc(100dvh-8rem)] overflow-y-auto">
          {song.notes.trim() && (
            <div>
              <div className="text-xs font-medium text-[var(--text-muted)] mb-1">Спільна нотатка (бачать усі)</div>
              <div className="text-sm text-[var(--text)] whitespace-pre-wrap rounded-xl bg-[var(--surface-2)] border border-[var(--line)] px-3 py-2">
                {song.notes}
              </div>
            </div>
          )}
          <div>
            <div className="text-xs font-medium text-[var(--text-muted)] mb-1">
              Моя нотатка — бачиш тільки ти{me ? `, ${me.name}` : ''}
            </div>
            <textarea rows={4} className={inputClass + ' resize-none'}
              placeholder="Напр.: вступ 4 такти · тут бек другим голосом · на мості тримати педаль"
              value={personal.note}
              onChange={(e) => setPersonal(song.id, { note: e.target.value })} />
          </div>
        </div>
      )}

      {editing && (
        <div className="no-print flex items-center gap-2 px-4 py-2.5 bg-[var(--accent)]/12 border-b border-[var(--line)]">
          <span className="text-xs text-[var(--text-muted)] flex-1">
            Затисни акорд і тягни, куди треба; тисни — щоб змінити; на слово — щоб додати.
            <b className="text-[var(--text)]"> Правку побачать усі учасники.</b>
          </span>
          <Button variant="chip" onClick={() => setEditing(false)}>Готово</Button>
        </div>
      )}

      <div ref={scrollRef} className="flex-1 overflow-y-auto">
        {showFile ? (
          myFile && myFileKey ? (
            <SongFile fileKey={myFileKey} fileName={myFile.name} personal />
          ) : (
            <SongFile fileKey={song.id} fileName={song.attachment?.name} />
          )
        ) : showOriginal ? (
          <div
            className="px-3 pt-3 overflow-x-auto"
            style={{ paddingBottom: 'calc(6rem + env(safe-area-inset-bottom))' }}
          >
            {/*
              Моноширинний шрифт — єдиний спосіб зберегти відступи джерела:
              усі символи однакової ширини, тож акорд лишається над своїм
              складом на будь-якому масштабі.
            */}
            <RawSong
              text={rawShown}
              fontSize={prefs.rawFontSize}
              showText={view !== 'grid'}
              showChords={view !== 'text'}
            />
          </div>
        ) : (
          // Відступ знизу задаємо стилем, а не класом: у шаблонному рядку
          // складальник його не бачить, і останні рядки ховались би під кнопками
          <div
            className={`px-3 pt-3${prefs.chordsAccent ? ' chords-accent' : ''}`}
            style={{ paddingBottom: 'calc(6rem + env(safe-area-inset-bottom))' }}
          >
            <SongBody
              sections={song.sections}
              arrangement={song.arrangement}
              view={view}
              transpose={transpose - personal.capo}
              targetKey={personal.capo ? shapeKey : currentKey}
              fontSize={prefs.fontSize}
              columns={prefs.columns}
              editing={editing}
              onPickChord={setSpot}
              onMoveChord={(m) => editSection(m.sectionId,
                (b) => moveChordTo(b, { line: m.line, index: m.index }, m.to))}
            />
          </div>
        )}
      </div>

      {/* Нижня панель: розмір тексту — його міняють найчастіше */}
      {immersive && (
        // У повному екрані лишається одна кнопка — вихід
        <button
          onClick={toggleImmersive}
          aria-label={t('view.exitFullscreen')}
          className="no-print fixed top-3 right-3 z-40 w-11 h-11 grid place-items-center
                     rounded-full glass-bar text-[var(--text-muted)] active:scale-90 transition"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 8V5a1 1 0 0 1 1-1h3M20 8V5a1 1 0 0 0-1-1h-3M4 16v3a1 1 0 0 0 1 1h3M20 16v3a1 1 0 0 1-1 1h-3" />
          </svg>
        </button>
      )}

      <div className={`no-print absolute inset-x-0 bottom-0 px-3 pb-safe transition-transform duration-200 ${
        immersive ? 'hidden' : barHidden ? 'translate-y-[130%]' : 'translate-y-0'}`}>
        {/* Швидкі дії — те, що міняють просто під час гри */}
        <div className="glass-bar flex items-center justify-around gap-1 rounded-3xl p-1.5 mb-2">
          <QuickButton
            label={t('view.columns')}
            active={prefs.columns === 2}
            disabled={showOriginal}
            onClick={() => setPrefs({
              columns: prefs.columns === 2 ? 1 : 2,
              // Дві колонки при великому шрифті нечитабельні — підганяємо одразу
              fontSize: prefs.columns === 2 ? prefs.fontSize : Math.min(prefs.fontSize, 15),
            })}
          >
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <line x1="12" y1="4" x2="12" y2="20" />
          </QuickButton>

          <QuickButton label={t('view.scale')} disabled={fontSize >= zoomMax} onClick={() => zoom(1)}>
            <circle cx="11" cy="11" r="7" />
            <line x1="20" y1="20" x2="16.5" y2="16.5" />
            <line x1="11" y1="8" x2="11" y2="14" />
            <line x1="8" y1="11" x2="14" y2="11" />
          </QuickButton>

          <QuickButton label={t('view.scale')} disabled={fontSize <= zoomMin} onClick={() => zoom(-1)}>
            <circle cx="11" cy="11" r="7" />
            <line x1="20" y1="20" x2="16.5" y2="16.5" />
            <line x1="8" y1="11" x2="14" y2="11" />
          </QuickButton>

          <QuickButton label={t('view.fullscreen')} onClick={toggleImmersive}>
            <path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7" />
          </QuickButton>
        </div>
      </div>

      {spot && (
        <ActionSheet
          title={spot.index >= 0 ? `Акорд ${spot.chord}` : 'Додати акорд'}
          subtitle={spot.index >= 0
            ? 'Посунь на склад ліворуч чи праворуч, або зміни його. Ще можна затиснути акорд і перетягнути'
            : 'Акорд стане над цим складом'}
          onClose={() => setSpot(null)}
          actions={spot.index >= 0 ? [
            {
              label: t('chord.move.left'), icon: '⬅️',
              onClick: () => editSection(spot.sectionId,
                (b) => moveChord(b, { line: spot.line, index: spot.index }, -1)),
            },
            {
              label: t('chord.move.right'), icon: '➡️',
              onClick: () => editSection(spot.sectionId,
                (b) => moveChord(b, { line: spot.line, index: spot.index }, 1)),
            },
            { label: t('chord.change'), icon: '🎸', onClick: () => setPicking(spot) },
            {
              label: t('chord.remove'), icon: '🗑', danger: true,
              onClick: () => editSection(spot.sectionId,
                (b) => removeChord(b, { line: spot.line, index: spot.index })),
            },
          ] : [
            { label: t('chord.addHere'), icon: '🎸', onClick: () => setPicking(spot) },
          ]}
        />
      )}

      {picking && (
        <ChordPicker
          title={picking.index >= 0 ? 'Новий акорд замість старого' : 'Який акорд поставити'}
          initial={picking.chord ? transposeChord(picking.chord, transpose, currentKey) : ''}
          onCancel={() => setPicking(null)}
          onConfirm={(chord) => {
            const stored = toStored(chord)
            editSection(picking.sectionId, (b) =>
              picking.index >= 0
                ? replaceChord(b, { line: picking.line, index: picking.index }, stored)
                : insertChord(b, picking.line, picking.textPos, stored))
            setPicking(null)
            setSpot(null)
          }}
        />
      )}
    </div>
  )
}

/** Стрілка переходу до сусідньої пісні служіння */
function SetlistStep({ label, onClick, dir }: {
  label: string
  onClick?(): void
  dir: 'prev' | 'next'
}) {
  return (
    <button
      onClick={onClick}
      disabled={!onClick}
      aria-label={label}
      className="w-11 h-9 grid place-items-center rounded-xl transition active:scale-90
                 text-[var(--text)] enabled:hover:bg-[var(--surface-hover)]
                 disabled:opacity-25 disabled:active:scale-100"
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path d={dir === 'next' ? 'M9 6l6 6-6 6' : 'M15 6l-6 6 6 6'} />
      </svg>
    </button>
  )
}

/** Кругла кнопка швидкої дії — сама іконка передається як вміст svg */
function QuickButton({ label, active, disabled, onClick, children }: {
  label: string
  active?: boolean
  disabled?: boolean
  onClick(): void
  children: React.ReactNode
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={active}
      className={`w-12 h-12 rounded-full grid place-items-center transition active:scale-90
        disabled:opacity-30 ${
        active
          ? 'bg-gradient-to-b from-amber-300 to-amber-500 text-slate-950'
          : 'glass text-[var(--text)]'}`}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {children}
      </svg>
    </button>
  )
}

function Toggle({ label, on, disabled, onClick }: {
  label: string; on: boolean; disabled?: boolean; onClick(): void
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-pressed={on}
      title={disabled ? 'Щось одне має лишитись увімкненим' : undefined}
      className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm border transition
        active:scale-[0.97] disabled:opacity-45 ${
        on ? 'bg-amber-500 text-slate-950 border-amber-400 font-semibold'
           : 'bg-[var(--surface-2)] text-[var(--text)] border-[var(--line)] hover:bg-[var(--surface-hover)]'}`}
    >
      <span className={`w-4 h-4 rounded grid place-items-center text-[11px] font-bold ${
        on ? 'bg-slate-950/20' : 'border border-[var(--line-strong)]'}`}>
        {on ? '✓' : ''}
      </span>
      {label}
    </button>
  )
}

export { semitonesBetween }
