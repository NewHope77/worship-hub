import { useEffect, useRef, useState } from 'react'
import type { Setlist, Song } from './types'
import { useStore } from './store'
import Login from './screens/Login'
import SongList from './screens/SongList'
import SongView from './screens/SongView'
import SongEditor from './screens/SongEditor'
import BulkImport from './screens/BulkImport'
import Profile from './screens/Profile'
import { SetlistList, SetlistView } from './screens/Setlists'
import ActionSheet from './components/ActionSheet'
import { rememberRoute, recallRoute } from './navMemory'

type Tab = 'songs' | 'setlists' | 'me'

type Route =
  | { name: 'tabs' }
  | {
      name: 'song'
      songId: string
      setlistTranspose: number | null
      /** З якого сету відкрито — щоб гортати служіння, не вертаючись у список */
      setlistId?: string
      /** Саме цей рядок сету: одна пісня може стояти в служінні двічі */
      itemId?: string
    }
  | { name: 'editSong'; songId: string | null }
  | { name: 'setlist'; setlistId: string }
  | { name: 'bulk' }

const TABS: { id: Tab; labelKey: 'nav.songs' | 'nav.setlists' | 'nav.me'; icon: string }[] = [
  { id: 'songs', labelKey: 'nav.songs', icon: '🎼' },
  { id: 'setlists', labelKey: 'nav.setlists', icon: '📋' },
  { id: 'me', labelKey: 'nav.me', icon: '👤' },
]

export default function App() {
  const { me, ready, data, upsertSetlist, t } = useStore()
  // Що було відкрито до оновлення сторінки — щоб жест «потягнути згори»
  // не починав усе заново
  const saved = useRef(recallRoute<Route>()).current
  const [tab, setTab] = useState<Tab>((saved?.tab as Tab) ?? 'songs')
  /*
   * Екрани тримаємо стосом і синхронізуємо з історією браузера — інакше
   * системна кнопка «назад» на телефоні закриває застосунок з першого ж
   * натискання, замість повернутись на крок назад.
   */
  const [stack, setStack] = useState<Route[]>(saved?.stack ?? [{ name: 'tabs' }])
  const route = stack[stack.length - 1]
  const [askExit, setAskExit] = useState(false)

  // Обробник «назад» живе поза рендером, тож актуальний стан беремо з ref
  const stackRef = useRef(stack)
  stackRef.current = stack
  const tabRef = useRef(tab)
  tabRef.current = tab
  const leaving = useRef(false)

  useEffect(() => {
    // Зайвий запис в історії: його «з'їдає» перше натискання «назад»,
    // і застосунок лишається відкритим. Після оновлення сторінки історія
    // теж порожня, тож відновлюємо по запису на кожен відкритий екран.
    const depth = (saved?.stack.length ?? 1)
    for (let i = 0; i < depth; i++) history.pushState({ wh: true }, '')

    const onPop = () => {
      if (leaving.current) return
      if (stackRef.current.length > 1) {
        setStack((s) => s.slice(0, -1))
        return
      }
      // Верхній рівень: запобіжник треба повернути, інакше наступне
      // натискання закриє застосунок повз наше питання
      history.pushState({ wh: true }, '')
      if (tabRef.current !== 'songs') {
        setTab('songs')
        return
      }
      setAskExit(true)
    }

    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  useEffect(() => { rememberRoute(stack, tab) }, [stack, tab])

  /** Заміна поточного екрана — для гортання сету «назад» веде в сет, а
   *  не назад по всіх переглянутих піснях */
  const replace = (r: Route) => setStack((st) => [...st.slice(0, -1), r])

  /** Перехід на новий екран — з відповідним записом в історії */
  const go = (r: Route) => {
    setStack((s) => [...s, r])
    history.pushState({ wh: true }, '')
  }

  const exitApp = () => {
    leaving.current = true
    setAskExit(false)
    // Знімаємо власні записи — далі система закриває застосунок сама
    history.go(-2)
    // Якщо вікном керує браузер, а не система
    setTimeout(() => window.close(), 300)
  }

  if (!ready) {
    return <div className="min-h-full grid place-items-center text-[var(--text-faint)]">завантаження…</div>
  }
  if (!me) return <Login />

  const song = route.name === 'song' || route.name === 'editSong'
    ? data.songs.find((s) => s.id === route.songId) ?? null
    : null
  const setlist: Setlist | null = route.name === 'setlist'
    ? data.setlists.find((s) => s.id === route.setlistId) ?? null
    : null

  // Повернення завжди через історію: так системна «назад» і кнопки
  // всередині застосунку роблять те саме
  const back = () => history.back()

  if (route.name === 'song' && song) {
    // Пісні служіння підряд — щоб перемикатись прямо з відкритої пісні
    const fromSetlist = route.setlistId
      ? data.setlists.find((s) => s.id === route.setlistId) ?? null
      : null
    const queue = fromSetlist ? fromSetlist.blocks.flatMap((b) => b.items) : []
    const at = queue.findIndex((i) => i.id === route.itemId)

    const jump = (to: number) => {
      const item = queue[to]
      if (!item) return
      replace({
        name: 'song',
        songId: item.songId,
        setlistTranspose: item.transpose,
        setlistId: route.setlistId,
        itemId: item.id,
      })
    }

    /*
     * Тональність служіння спільна для групи, тож міняти її з екрана пісні
     * можна — але зміна йде в сам сет, щоб усі грали в одній.
     */
    const setSetlistTranspose = fromSetlist && at >= 0
      ? (semitones: number) => {
          upsertSetlist({
            ...fromSetlist,
            blocks: fromSetlist.blocks.map((b) => ({
              ...b,
              items: b.items.map((it) =>
                it.id === route.itemId ? { ...it, transpose: semitones } : it),
            })),
            updatedAt: Date.now(),
          })
          replace({ ...route, setlistTranspose: semitones })
        }
      : undefined

    return (
      <SongView
        song={song}
        setlistTranspose={route.setlistTranspose}
        onSetlistTranspose={setSetlistTranspose}
        setlistPosition={at >= 0 ? { at: at + 1, total: queue.length } : null}
        onPrevSong={at > 0 ? () => jump(at - 1) : undefined}
        onNextSong={at >= 0 && at < queue.length - 1 ? () => jump(at + 1) : undefined}
        onBack={back}
        onEdit={() => go({ name: 'editSong', songId: song.id })}
      />
    )
  }

  if (route.name === 'editSong') {
    return <SongEditor song={song} onDone={back} />
  }

  if (route.name === 'bulk') {
    return <BulkImport onDone={back} />
  }

  if (route.name === 'setlist' && setlist) {
    return (
      <SetlistView
        setlist={setlist}
        onBack={back}
        onOpenSong={(s: Song, transpose: number, itemId: string) =>
          go({
            name: 'song',
            songId: s.id,
            setlistTranspose: transpose,
            setlistId: setlist.id,
            itemId,
          })}
      />
    )
  }

  return (
    <div className="min-h-full flex flex-col">
      {/*
        Запас під вкладки: вони стали вищими (скляні картки), плюс на телефонах
        знизу є безпечна зона. Без цього кінець сторінки ховається під ними.
      */}
      <div className="flex-1 pb-[calc(7rem+env(safe-area-inset-bottom,0px))]">
        {tab === 'songs' && (
          <SongList
            onOpen={(s) => go({ name: 'song', songId: s.id, setlistTranspose: null })}
            onNew={() => go({ name: 'editSong', songId: null })}
            onBulk={() => go({ name: 'bulk' })}
            onEdit={(s) => go({ name: 'editSong', songId: s.id })}
          />
        )}
        {tab === 'setlists' && (
          <SetlistList onOpen={(sl) => go({ name: 'setlist', setlistId: sl.id })} />
        )}
        {tab === 'me' && <Profile />}
      </div>

      {/* Вкладки — окремі скляні картки, під палець */}
      {/*
        Підкладка під вкладками: самі картки щільні, але між ними є проміжки,
        і крізь них просвічував текст, що прокручується нижче.
      */}
      <nav className="no-print fixed bottom-0 inset-x-0 z-40 px-3 pb-safe
                      bg-gradient-to-t from-[var(--bar)] via-[var(--bar)] to-transparent pt-6">
        <div className="flex gap-2 max-w-lg mx-auto pb-3">
          {TABS.map((item) => (
            <button key={item.id} onClick={() => setTab(item.id)}
              className={`glass-bar flex-1 flex flex-col items-center justify-center gap-0.5 h-16
                rounded-3xl transition active:scale-95 ${
                tab === item.id
                  ? 'text-[var(--accent)] !bg-[var(--glass-strong)]'
                  : 'text-[var(--text-muted)]'}`}>
              <span className="text-xl leading-none">{item.icon}</span>
              <span className="text-[11px] font-semibold">{t(item.labelKey)}</span>
            </button>
          ))}
        </div>
      </nav>

      {askExit && (
        <ActionSheet
          title="Вийти із застосунку?"
          subtitle="Пісні й налаштування збережені — усе буде на місці"
          onClose={() => setAskExit(false)}
          actions={[{ label: 'Вийти', icon: '👋', danger: true, onClick: exitApp }]}
        />
      )}
    </div>
  )
}
