import { getStore } from '@netlify/blobs'

export const config = { schedule: '@hourly' }

export default async function expire() {
  const store = getStore({ name: 'rooms', consistency: 'strong' })
  const cutoff = Date.now() - 6 * 60 * 60 * 1000
  const { blobs } = await store.list()
  for (const { key } of blobs) {
    const entry = await store.getMetadata(key)
    if (entry?.metadata.updated < cutoff) await store.delete(key)
  }
}
