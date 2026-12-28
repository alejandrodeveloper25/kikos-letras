import { getStore } from '@netlify/blobs'
import { setTimeout as wait } from 'node:timers/promises'
import { processRoom } from '../../room.js'

const lifetime = 6 * 60 * 60 * 1000
const reply = data => Response.json(data, { headers: { 'Cache-Control': 'no-store' } })
const reject = error => reply({ response: { ok: false, error } })

export default async function handle(request) {
  if (request.method !== 'POST') return new Response(null, { status: 405 })
  const url = new URL(request.url).origin
  const origin = request.headers.get('origin')
  if (origin && origin !== url) return new Response(null, { status: 403 })
  const body = await request.text()
  if (body.length > 16384) return new Response(null, { status: 413 })
  let data
  try {
    data = JSON.parse(body)
  } catch {
    return reject('Solicitud inválida.')
  }
  const { event, payload = {}, token, code, revision } = data || {}
  if (typeof event !== 'string' || !payload || typeof payload !== 'object' ||
      (event !== 'create' && (typeof code !== 'string' || !/^\d{6}$/.test(code)))) {
    return reject('Comprueba el código de la sala.')
  }
  const store = getStore({ name: 'rooms', consistency: 'strong' })
  for (let attempt = 0; attempt < 12; attempt++) {
    const entry = event === 'create' ? null : await store.getWithMetadata(code, { type: 'json' })
    if (event !== 'create' && (!entry || Date.now() - entry.data.updated >= lifetime)) {
      return reject('Esta sala ya no está disponible.')
    }
    const { room, response, state, changed } = await processRoom({
      room: entry?.data, event, payload, token, url
    })
    if (!room) return reply({ response })
    if (changed) {
      room.revision = (room.revision || 0) + 1
      const saved = await store.setJSON(room.code, room, {
        ...(entry ? { onlyIfMatch: entry.etag } : { onlyIfNew: true }),
        metadata: { updated: room.updated }
      })
      if (!saved.modified) {
        await wait(15 + Math.random() * 50)
        continue
      }
    }
    const unchanged = event === 'sync' && revision === room.revision
    return reply({ response, revision: room.revision, state: unchanged ? undefined : state })
  }
  return reject('Hay varias respuestas a la vez. Inténtalo de nuevo.')
}
