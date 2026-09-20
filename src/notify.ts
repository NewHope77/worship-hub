/**
 * Сповіщення про те, що хтось додав пісню.
 *
 * Працює, поки застосунок живий — відкритий або згорнутий у фоні. Щоб
 * повідомлення приходило й тоді, коли застосунок вивантажено з пам'яті,
 * потрібен сервер розсилки; його тут немає, тому все, що люди пропустили,
 * показується позначкою «нове» при наступному відкритті.
 */

const KEY = 'worship-hub:notify'
const ICON = `${import.meta.env.BASE_URL}icon-192.png`

export function notifySupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window
}

/** Людина вже дозволила показ і не вимикала його в налаштуваннях */
export function notifyEnabled(): boolean {
  if (!notifySupported()) return false
  try {
    return Notification.permission === 'granted' && localStorage.getItem(KEY) !== 'off'
  } catch {
    return false
  }
}

/** Дозвіл ще не питали — є сенс запропонувати */
export function notifyUnasked(): boolean {
  return notifySupported() && Notification.permission === 'default'
}

export async function enableNotifications(): Promise<boolean> {
  if (!notifySupported()) return false
  try {
    const answer = Notification.permission === 'granted'
      ? 'granted'
      : await Notification.requestPermission()
    if (answer !== 'granted') return false
    localStorage.setItem(KEY, 'on')
    return true
  } catch {
    return false
  }
}

export function disableNotifications(): void {
  try { localStorage.setItem(KEY, 'off') } catch { /* сховище недоступне */ }
}

/**
 * Показує системне повідомлення. Через service worker — тоді воно
 * поводиться як у звичайних застосунків: лишається в шторці й відкриває
 * застосунок дотиком.
 */
export async function showNotice(title: string, body: string, tag: string): Promise<void> {
  if (!notifyEnabled()) return
  try {
    const registration = await navigator.serviceWorker?.getRegistration()
    if (registration?.showNotification) {
      await registration.showNotification(title, {
        body,
        tag,
        icon: ICON,
        badge: ICON,
        // Однакова мітка замінює попереднє повідомлення, а не множить їх
        data: { url: import.meta.env.BASE_URL },
      })
      return
    }
    new Notification(title, { body, tag, icon: ICON })
  } catch {
    /* браузер відмовив — лишається банер усередині застосунку */
  }
}
