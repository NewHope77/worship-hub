/**
 * Оригінали пісень — знімки, фото, PDF — у спільній базі групи.
 *
 * Раніше файл лишався тільки на тому телефоні, де його додали, і решта
 * бачила «файл недоступний». Тепер він їде в базу поряд з піснею, тож
 * доступний усім, як і текст.
 *
 * Файли лежать окремими рядками з ключем `file:<пісня>` і навмисно не
 * потрапляють у загальне завантаження даних: інакше кожен запуск тягнув би
 * усі мегабайти разом зі списком пісень. Читаємо поштучно, коли треба.
 */
import { readCloudConfig } from './config'
import type { StoredFile } from './files'

/** Префікс ключа: за ним же ці рядки виключаються із загального читання */
export const FILE_ROW_PREFIX = 'file:'

/**
 * Більший файл база прийме, але чекати його на мобільному інтернеті
 * посеред служіння — погана ідея.
 */
export const MAX_CLOUD_FILE = 8 * 1024 * 1024

/**
 * Ключ свого варіанта файлу. Особисті файли живуть поряд зі спільними,
 * але під власним ключем — тож не перетинаються між учасниками.
 */
export function personalFileKey(songId: string, memberId: string): string {
  return `${songId}::${memberId}`
}


interface CloudFileRow {
  name: string
  type: string
  size: number
  /** Вміст у base64 — jsonb двійкових даних не тримає */
  content: string
}

function endpoint(): { url: string; key: string } | null {
  const config = readCloudConfig()
  if (!config) return null
  return { url: `${config.url}/rest/v1/shared`, key: config.anonKey }
}

/** Чи взагалі є куди складати файли */
export function cloudFilesAvailable(): boolean {
  return endpoint() !== null
}

function headers(key: string, extra: Record<string, string> = {}): Record<string, string> {
  return { apikey: key, Authorization: `Bearer ${key}`, ...extra }
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buffer = new Uint8Array(await blob.arrayBuffer())
  // Порціями, бо на великому файлі аргументи не влазять у стек виклику
  let binary = ''
  const CHUNK = 0x8000
  for (let i = 0; i < buffer.length; i += CHUNK) {
    binary += String.fromCharCode(...buffer.subarray(i, i + CHUNK))
  }
  return btoa(binary)
}

function base64ToBlob(content: string, type: string): Blob {
  const binary = atob(content)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return new Blob([bytes], { type })
}

/** Кладе файл у спільну базу. Повертає false, якщо файл завеликий. */
export async function uploadSongFile(
  songId: string,
  file: { name: string; type: string; size: number; blob: Blob },
): Promise<boolean> {
  const target = endpoint()
  if (!target) return false
  if (file.size > MAX_CLOUD_FILE) return false

  const row: CloudFileRow = {
    name: file.name,
    type: file.type,
    size: file.size,
    content: await blobToBase64(file.blob),
  }

  const response = await fetch(target.url, {
    method: 'POST',
    headers: headers(target.key, {
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates',
    }),
    body: JSON.stringify({
      id: FILE_ROW_PREFIX + songId,
      data: row,
      updated_at: new Date().toISOString(),
    }),
  })
  return response.ok
}

/** Чи лежить файл цієї пісні у спільній базі — без завантаження вмісту */
export async function cloudFileExists(songId: string): Promise<boolean> {
  const target = endpoint()
  if (!target) return false
  try {
    const response = await fetch(
      `${target.url}?id=eq.${encodeURIComponent(FILE_ROW_PREFIX + songId)}&select=id`,
      { headers: headers(target.key) },
    )
    if (!response.ok) return false
    return ((await response.json()) as unknown[]).length > 0
  } catch {
    return false
  }
}

/** Забирає файл зі спільної бази */
export async function downloadSongFile(songId: string): Promise<StoredFile | null> {
  const target = endpoint()
  if (!target) return null
  try {
    const response = await fetch(
      `${target.url}?id=eq.${encodeURIComponent(FILE_ROW_PREFIX + songId)}&select=data`,
      { headers: headers(target.key) },
    )
    if (!response.ok) return null
    const rows = (await response.json()) as { data: CloudFileRow }[]
    const row = rows[0]?.data
    if (!row?.content) return null
    return {
      songId,
      name: row.name,
      type: row.type,
      size: row.size,
      blob: base64ToBlob(row.content, row.type),
      savedAt: Date.now(),
    }
  } catch {
    return null
  }
}

/** Прибирає файл зі спільної бази — коли пісню видалили */
export async function deleteCloudFile(songId: string): Promise<void> {
  const target = endpoint()
  if (!target) return
  try {
    await fetch(`${target.url}?id=eq.${encodeURIComponent(FILE_ROW_PREFIX + songId)}`, {
      method: 'DELETE',
      headers: headers(target.key),
    })
  } catch {
    /* не вийшло — рядок просто полежить зайвим */
  }
}

/**
 * Прибирає і спільний оригінал пісні, і всі особисті варіанти учасників —
 * коли пісню видалили, тримати їх немає для чого.
 */
export async function deleteAllSongFiles(songId: string): Promise<void> {
  const target = endpoint()
  if (!target) return
  try {
    await fetch(
      `${target.url}?id=like.${encodeURIComponent(FILE_ROW_PREFIX + songId + '*')}`,
      { method: 'DELETE', headers: headers(target.key) },
    )
  } catch {
    /* не вийшло — рядки просто полежать зайвими */
  }
}
