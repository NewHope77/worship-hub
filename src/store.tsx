import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { pushLocalFilesToCloud } from './storage/syncFiles'
import { showNotice } from './notify'
import { announce } from './push'
import { personalFileKey } from './storage/cloudFiles'
import type { ReactNode } from 'react'
import type { AppData, Member, MemberPrefs, Setlist, Song, SongPersonal, ViewMode } from './types'
import { INSTRUMENTS } from './types'
import { storage } from './storage'
import { detectLang, translator, saveStoredLang } from './i18n'
import type { Key } from './i18n'

const MEMBER_KEY = 'worship-hub:me'

export const DEFAULT_PREFS: MemberPrefs = {
  viewMode: 'chords',
  fontSize: 17,
  showCapo: true,
  layout: 'parsed',
  rawFontSize: 13,
  theme: 'dark',
  chordsAccent: false,
  columns: 1,
  lang: detectLang(),
}

interface Store {
  data: AppData
  ready: boolean
  me: Member | null
  meId: string | null
  signIn(id: string): void
  signOut(): void

  prefs: MemberPrefs
  setPrefs(patch: Partial<MemberPrefs>): void
  /** Переклад рядка інтерфейсу поточною мовою учасника */
  t(key: Key): string

  upsertSong(song: Song): void
  deleteSong(id: string): void
  /** Порядок пісень у списку — після перетягування */
  reorderSongs(ids: string[]): void
  upsertSetlist(sl: Setlist): void
  deleteSetlist(id: string): void
  upsertMember(m: Member): void
  deleteMember(id: string): void
  /** Замінити всі дані одразу — для відновлення з файлу */
  replaceAll(next: AppData): void

  /** Хтось щойно додав пісню — показуємо це смужкою в застосунку */
  notice: { title: string; body: string } | null
  dismissNotice(): void

  personalFor(songId: string): SongPersonal
  /** Патч може бути функцією — тоді він бачить актуальне значення, а не те,
   *  що було на момент рендеру: інакше швидкі кліки поспіль губились. */
  setPersonal(
    songId: string,
    patch: PersonalPatch | ((current: SongPersonal) => PersonalPatch),
  ): void
}

type PersonalPatch = Partial<Omit<SongPersonal, 'id' | 'memberId' | 'songId'>>

const Ctx = createContext<Store | null>(null)

const EMPTY: AppData = { members: [], songs: [], setlists: [], personal: [], prefs: {} }

export function StoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<AppData>(EMPTY)
  const [ready, setReady] = useState(false)
  const [meId, setMeId] = useState<string | null>(() => localStorage.getItem(MEMBER_KEY))
  // Перемальовує екран входу після зміни мови, коли учасника ще немає
  const [langTick, setLangTick] = useState(0)
  // Не записуємо назад те, що щойно прилетіло ззовні
  const skipSave = useRef(true)
  /** Пісні, які застосунок уже бачив — щоб відрізнити щойно додані */
  const knownSongs = useRef<Set<string> | null>(null)
  const [notice, setNotice] = useState<{ title: string; body: string } | null>(null)
  // Обробник змін живе поза рендером, тож свій id беремо з ref
  const meIdRef = useRef(meId)
  meIdRef.current = meId

  useEffect(() => {
    let alive = true
    storage.load().then((d) => {
      if (!alive) return
      skipSave.current = true
      setData(d)
      setReady(true)
      // Усе, що вже є, — не новина: інакше перший запуск засипав би
      // сповіщеннями про кожну пісню в базі
      knownSongs.current = new Set(d.songs.map((s) => s.id))
      // Оригінали, що лежать лише тут, доправляємо в спільну базу — щоб
      // знімки й документи бачили всі, а не тільки той, хто їх додав.
      // Свої варіанти теж: вони особисті, але мають бути на всіх пристроях.
      const withFiles = d.songs.filter((s) => s.attachment).map((s) => s.id)
      const mine = d.personal
        .filter((p) => p.personalFile)
        .map((p) => personalFileKey(p.songId, p.memberId))
      if (withFiles.length || mine.length) void pushLocalFilesToCloud([...withFiles, ...mine])
    })
    const unsub = storage.subscribe((d) => {
      skipSave.current = true

      // Свої ж додавання назад не оголошуємо
      const seen = knownSongs.current
      if (seen) {
        const added = d.songs.filter((s) => !seen.has(s.id) && s.createdBy !== meIdRef.current)
        if (added.length) {
          const title = added.length === 1 ? 'Нова пісня' : `Нових пісень: ${added.length}`
          const body = added.length === 1
            ? added[0].title || 'Без назви'
            : added.map((s) => s.title || 'Без назви').join(', ')
          setNotice({ title, body })
          void showNotice(title, body, 'new-songs')
        }
      }
      knownSongs.current = new Set(d.songs.map((s) => s.id))

      setData(d)
    })
    return () => { alive = false; unsub() }
  }, [])

  useEffect(() => {
    if (!ready) return
    if (skipSave.current) { skipSave.current = false; return }
    void storage.save(data)
  }, [data, ready])

  const me = useMemo(
    () => data.members.find((m) => m.id === meId) ?? null,
    [data.members, meId],
  )

  const prefs = useMemo<MemberPrefs>(() => {
    // Учасника ще не обрано — беремо мову, збережену на пристрої
    if (!me) return { ...DEFAULT_PREFS, lang: detectLang() }
    const saved = data.prefs[me.id]
    if (saved) return { ...DEFAULT_PREFS, ...saved }
    // Перший вхід — беремо режим із головного інструмента
    const primary = INSTRUMENTS.find((i) => i.id === me.instruments[0])
    return { ...DEFAULT_PREFS, viewMode: primary?.defaultView ?? 'chords' }
  }, [me, data.prefs, langTick])

  // Тема живе на <html>, щоб фон сторінки й системні елементи змінювались разом
  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle('theme-light', prefs.theme === 'light')
    root.classList.toggle('theme-dark', prefs.theme !== 'light')
    const meta = document.querySelector('meta[name="theme-color"]')
    meta?.setAttribute('content', prefs.theme === 'light' ? '#f6f7f9' : '#0f1115')
  }, [prefs.theme])

  const store: Store = {
    data,
    ready,
    me,
    meId,

    signIn(id) {
      localStorage.setItem(MEMBER_KEY, id)
      setMeId(id)
    },
    signOut() {
      localStorage.removeItem(MEMBER_KEY)
      setMeId(null)
    },

    prefs,
    t: translator(prefs.lang),
    setPrefs(patch) {
      // Мову можна змінити ще до входу — тоді зберігаємо її на пристрої
      if (patch.lang) saveStoredLang(patch.lang)
      if (!me) {
        if (patch.lang) setLangTick((n) => n + 1)
        return
      }
      setData((d) => ({ ...d, prefs: { ...d.prefs, [me.id]: { ...prefs, ...patch } } }))
    },

    upsertSong(song) {
      setData((d) => {
        const next = { ...song, updatedAt: Date.now() }
        const i = d.songs.findIndex((s) => s.id === song.id)
        // Пісня нова — просимо сервер сповістити решту групи. Ті, хто
        // тримає застосунок відкритим, і так побачать смужку; розсилка
        // потрібна тим, у кого застосунок закритий
        if (i === -1 && meIdRef.current) {
          void announce('Нова пісня', next.title || 'Без назви', meIdRef.current)
        }
        const songs = i === -1 ? [...d.songs, next] : d.songs.map((s) => (s.id === song.id ? next : s))
        const songOrder = i === -1 && d.songOrder?.length
          ? [...d.songOrder, song.id]
          : d.songOrder
        return { ...d, songs, songOrder }
      })
    },
    reorderSongs(ids) {
      setData((d) => ({ ...d, songOrder: ids }))
    },

    deleteSong(id) {
      setData((d) => ({
        ...d,
        songs: d.songs.filter((s) => s.id !== id),
        songOrder: d.songOrder?.filter((x) => x !== id),
        personal: d.personal.filter((p) => p.songId !== id),
        setlists: d.setlists.map((sl) => ({
          ...sl,
          blocks: (sl.blocks ?? []).map((b) => ({
            ...b,
            items: b.items.filter((it) => it.songId !== id),
          })),
        })),
      }))
    },

    upsertSetlist(sl) {
      setData((d) => {
        const next = { ...sl, updatedAt: Date.now() }
        const i = d.setlists.findIndex((x) => x.id === sl.id)
        const setlists = i === -1 ? [...d.setlists, next] : d.setlists.map((x) => (x.id === sl.id ? next : x))
        return { ...d, setlists }
      })
    },
    deleteSetlist(id) {
      setData((d) => ({ ...d, setlists: d.setlists.filter((s) => s.id !== id) }))
    },

    upsertMember(m) {
      setData((d) => {
        const i = d.members.findIndex((x) => x.id === m.id)
        const members = i === -1 ? [...d.members, m] : d.members.map((x) => (x.id === m.id ? m : x))
        return { ...d, members }
      })
    },
    deleteMember(id) {
      setData((d) => ({ ...d, members: d.members.filter((m) => m.id !== id) }))
    },

    replaceAll(next) {
      setData(next)
    },

    notice,
    dismissNotice: () => setNotice(null),

    personalFor(songId) {
      const id = `${meId}:${songId}`
      return (
        data.personal.find((p) => p.id === id) ?? {
          id, memberId: meId ?? '', songId,
          transpose: 0, capo: 0, viewMode: null, note: '',
        }
      )
    },
    setPersonal(songId, patch) {
      if (!meId) return
      const id = `${meId}:${songId}`
      setData((d) => {
        const existing = d.personal.find((p) => p.id === id)
        const base: SongPersonal = existing ?? {
          id, memberId: meId, songId, transpose: 0, capo: 0, viewMode: null, note: '',
        }
        const next = { ...base, ...(typeof patch === 'function' ? patch(base) : patch) }
        const personal = existing
          ? d.personal.map((p) => (p.id === id ? next : p))
          : [...d.personal, next]
        return { ...d, personal }
      })
    },
  }

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>
}

export function useStore(): Store {
  const s = useContext(Ctx)
  if (!s) throw new Error('useStore має викликатись усередині <StoreProvider>')
  return s
}

/** Активний режим перегляду для пісні: особистий > загальний */
export function effectiveView(personal: SongPersonal, prefs: MemberPrefs): ViewMode {
  return personal.viewMode ?? prefs.viewMode
}
