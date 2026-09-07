/**
 * Оновлення застосунку на телефоні.
 *
 * Встановлений PWA телефон тримає в пам'яті тижнями: сторінка не
 * перезавантажується, а отже й нова версія не шукається — люди лишаються на
 * старій збірці й не розуміють, чому нічого не змінилось. Тому перевіряємо
 * самі: щоразу, коли застосунок повертається на екран, і раз на кілька
 * хвилин, поки він відкритий. Знайшли нове — ставимо й перезавантажуємо.
 */
import { registerSW } from 'virtual:pwa-register'

/** Як часто питати сервер про нову версію, поки застосунок відкритий */
const CHECK_EVERY = 5 * 60 * 1000

export function setupAutoUpdate(): void {
  const updateSW = registerSW({
    immediate: true,
    onRegisteredSW(_url, registration) {
      if (!registration) return

      const check = () => {
        // Оновлюватись без мережі немає сенсу — лише зайві помилки в консолі
        if (navigator.onLine) void registration.update().catch(() => {})
      }

      setInterval(check, CHECK_EVERY)
      // Повернення до застосунку — найчастіша мить, коли варто перевірити
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check()
      })
      window.addEventListener('online', check)
    },
    onNeedRefresh() {
      // Питати дозволу немає про що: нова версія просто має стати на місце
      void updateSW(true)
    },
  })
}

/** Час збірки — щоб було видно, свіжа версія на пристрої чи ні */
export const BUILD_TIME: string = __BUILD_TIME__
