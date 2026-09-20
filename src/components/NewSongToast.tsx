import { useEffect } from 'react'
import { useStore } from '../store'

/**
 * Смужка «хтось додав пісню» поверх будь-якого екрана.
 *
 * Системне повідомлення показується тільки з дозволу і тільки поки
 * застосунок живий, а ця смужка працює завжди — тож новину видно навіть
 * тому, хто сповіщення не вмикав.
 */
export default function NewSongToast() {
  const { notice, dismissNotice } = useStore()

  useEffect(() => {
    if (!notice) return
    // Сама зникає: під час служіння нема коли закривати повідомлення
    const timer = setTimeout(dismissNotice, 7000)
    return () => clearTimeout(timer)
  }, [notice, dismissNotice])

  if (!notice) return null

  return (
    <div className="no-print fixed inset-x-0 top-0 z-50 px-3 pt-safe pointer-events-none">
      <button
        onClick={dismissNotice}
        className="pointer-events-auto w-full glass-bar rounded-2xl px-4 py-3 mt-2
                   flex items-center gap-3 text-left shadow-2xl
                   animate-[sheetUp_.2s_ease-out] active:scale-[0.99] transition"
      >
        <span className="text-xl leading-none shrink-0">🎵</span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-sm text-[var(--text)]">{notice.title}</span>
          <span className="block text-xs text-[var(--text-muted)] truncate">{notice.body}</span>
        </span>
        <span className="text-[var(--text-faint)] text-sm shrink-0">✕</span>
      </button>
    </div>
  )
}
