/**
 * Сповіщення, які приходять навіть при закритому застосунку.
 *
 * Кожен пристрій реєструється у служби розсилки свого браузера й лишає
 * свою адресу в спільній базі. Коли хтось додає пісню, маленька програма
 * на сервері бере всі ці адреси й розсилає повідомлення — телефонам не
 * треба для цього тримати застосунок відкритим.
 *
 * Секретний ключ розсилки живе тільки на сервері; у застосунку — лише
 * публічний, яким пристрій себе реєструє.
 */
import { readCloudConfig } from './storage/config'

const PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC as string | undefined

/** Рядки підписок лежать у спільній таблиці поряд з файлами */
const ROW_PREFIX = 'push:'

export function pushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    !!PUBLIC_KEY
  )
}

/** Ключ служби приходить рядком, а браузер чекає на байти */
function keyToBytes(base64: string): ArrayBuffer {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4))
    .replace(/-/g, '+')
    .replace(/_/g, '/')
  const raw = atob(padded)
  const buffer = new ArrayBuffer(raw.length)
  const bytes = new Uint8Array(buffer)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return buffer
}

/** Своя адреса в службі розсилки — за нею ж рядок і оновлюється */
function rowId(endpoint: string): string {
  let hash = 0
  for (let i = 0; i < endpoint.length; i++) {
    hash = (hash * 31 + endpoint.charCodeAt(i)) | 0
  }
  return ROW_PREFIX + Math.abs(hash).toString(36)
}

function endpointOf(config: { url: string }): string {
  return `${config.url}/rest/v1/shared`
}

/**
 * Реєструє цей телефон. Повертає false, якщо браузер не вміє або
 * людина не дала дозволу.
 */
export async function subscribeDevice(memberId: string): Promise<boolean> {
  const config = readCloudConfig()
  if (!pushSupported() || !config || !PUBLIC_KEY) return false

  try {
    const registration = await navigator.serviceWorker.ready
    const existing = await registration.pushManager.getSubscription()
    const subscription = existing ?? (await registration.pushManager.subscribe({
      // Без цього браузери підписку не дають: сповіщення мусить бути видимим
      userVisibleOnly: true,
      applicationServerKey: keyToBytes(PUBLIC_KEY),
    }))

    const response = await fetch(endpointOf(config), {
      method: 'POST',
      headers: {
        apikey: config.anonKey,
        Authorization: `Bearer ${config.anonKey}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates',
      },
      body: JSON.stringify({
        id: rowId(subscription.endpoint),
        data: { memberId, subscription: subscription.toJSON(), savedAt: Date.now() },
        updated_at: new Date().toISOString(),
      }),
    })
    return response.ok
  } catch {
    // Дозволу немає або служба недоступна — лишаємось на сповіщеннях,
    // які працюють, поки застосунок живий
    return false
  }
}

/** Прибирає цей телефон із розсилки */
export async function unsubscribeDevice(): Promise<void> {
  const config = readCloudConfig()
  try {
    const registration = await navigator.serviceWorker.ready
    const subscription = await registration.pushManager.getSubscription()
    if (!subscription) return
    const id = rowId(subscription.endpoint)
    await subscription.unsubscribe()
    if (!config) return
    await fetch(`${endpointOf(config)}?id=eq.${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { apikey: config.anonKey, Authorization: `Bearer ${config.anonKey}` },
    })
  } catch {
    /* не вийшло — рядок просто полежить зайвим */
  }
}

/**
 * Просить сервер розіслати новину решті групи.
 *
 * Розсилка йде саме з сервера: секретний ключ у застосунок не потрапляє.
 * Якщо програма розсилки ще не піднята, виклик тихо не вдається — усі,
 * хто тримає застосунок відкритим, новину все одно побачать.
 */
export async function announce(title: string, body: string, fromMemberId: string): Promise<void> {
  const config = readCloudConfig()
  if (!config) return
  try {
    await fetch(`${config.url}/functions/v1/notify`, {
      method: 'POST',
      headers: {
        apikey: config.anonKey,
        Authorization: `Bearer ${config.anonKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title, body, from: fromMemberId }),
    })
  } catch {
    /* розсилки немає — не страшно */
  }
}

export { ROW_PREFIX as PUSH_ROW_PREFIX }
