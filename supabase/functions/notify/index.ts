/**
 * Розсилка сповіщень групі.
 *
 * Живе на сервері Supabase, а не в застосунку, з однієї причини: щоб
 * розіслати повідомлення, потрібен секретний ключ, а все, що потрапляє
 * в застосунок, видно кожному, хто його відкриє.
 *
 * Застосунок лише просить: «хтось додав пісню». Функція бере всі
 * зареєстровані телефони зі спільної таблиці й розсилає новину — крім
 * того, хто цю пісню й додав.
 *
 * Потрібні змінні: VAPID_PUBLIC, VAPID_PRIVATE, VAPID_SUBJECT
 * (SUPABASE_URL і SUPABASE_SERVICE_ROLE_KEY Supabase підставляє сам).
 */
import webpush from 'npm:web-push@3.6.7'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

interface PushRow {
  id: string
  data: {
    memberId?: string
    subscription?: { endpoint: string; keys?: { p256dh: string; auth: string } }
  }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  })

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (request.method !== 'POST') return json({ error: 'only POST' }, 405)

  const url = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const publicKey = Deno.env.get('VAPID_PUBLIC')
  const privateKey = Deno.env.get('VAPID_PRIVATE')
  const subject = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:worship-hub@example.com'

  if (!url || !serviceKey || !publicKey || !privateKey) {
    return json({ error: 'бракує налаштувань розсилки' }, 500)
  }

  let payload: { title?: string; body?: string; from?: string }
  try {
    payload = await request.json()
  } catch {
    return json({ error: 'очікувався JSON' }, 400)
  }

  const title = (payload.title ?? 'Worship Hub').slice(0, 80)
  const body = (payload.body ?? '').slice(0, 160)
  const from = payload.from ?? ''

  webpush.setVapidDetails(subject, publicKey, privateKey)

  // Адреси телефонів лежать у спільній таблиці поряд з рештою даних
  const rowsResponse = await fetch(
    `${url}/rest/v1/shared?select=id,data&id=like.push:*`,
    { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } },
  )
  if (!rowsResponse.ok) {
    return json({ error: 'не вдалося прочитати підписки' }, 502)
  }
  const rows = (await rowsResponse.json()) as PushRow[]

  const message = JSON.stringify({ title, body, tag: 'new-songs' })
  let sent = 0
  const stale: string[] = []

  await Promise.all(rows.map(async (row) => {
    const subscription = row.data?.subscription
    if (!subscription?.endpoint) return
    // Той, хто додав пісню, вже про це знає
    if (from && row.data?.memberId === from) return

    try {
      await webpush.sendNotification(subscription as never, message, { TTL: 3600 })
      sent++
    } catch (error) {
      // Телефон відписався або застосунок перевстановили — адреса мертва
      const status = (error as { statusCode?: number }).statusCode
      if (status === 404 || status === 410) stale.push(row.id)
    }
  }))

  // Мертві адреси прибираємо, щоб наступні розсилки не гаяли на них час
  if (stale.length) {
    const list = stale.map((id) => `"${encodeURIComponent(id)}"`).join(',')
    await fetch(`${url}/rest/v1/shared?id=in.(${list})`, {
      method: 'DELETE',
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
    })
  }

  return json({ sent, devices: rows.length, removed: stale.length })
})
