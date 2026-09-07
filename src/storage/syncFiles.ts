/**
 * Доправлення оригіналів у спільну базу.
 *
 * Файли, додані до появи спільного сховища, лежать лише на тому пристрої,
 * де їх імпортували, — решта групи бачить пісню без оригіналу. Тут вони
 * тихо переносяться в базу: по одному, у фоні, без жодних дій від людини.
 */
import { readSongFile } from './files'
import { cloudFileExists, uploadSongFile, cloudFilesAvailable, MAX_CLOUD_FILE } from './cloudFiles'

/** Щоб не робити ту саму роботу двічі за запуск */
const handled = new Set<string>()

export async function pushLocalFilesToCloud(songIds: string[]): Promise<number> {
  if (!cloudFilesAvailable()) return 0
  let sent = 0

  for (const songId of songIds) {
    if (handled.has(songId)) continue
    handled.add(songId)
    try {
      const local = await readSongFile(songId)
      if (!local || local.size > MAX_CLOUD_FILE) continue
      if (await cloudFileExists(songId)) continue
      if (await uploadSongFile(songId, local)) sent++
    } catch {
      // Мережа могла зникнути — спробуємо наступного запуску
      handled.delete(songId)
    }
  }

  return sent
}
