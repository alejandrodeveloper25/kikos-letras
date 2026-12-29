'use strict'

const version = 'kiko-letras-v11'
const shell = [
  '/', '/manifest.webmanifest', '/pwa.js', '/style.css', '/avatars.css',
  '/game.js', '/avatars.js', '/libraries.js', '/hints.js', '/narration.js', '/assets/lucide.js',
  '/assets/temas.m4a',
  '/sound.js', '/sounds/library.mp3', '/sounds/book.mp3',
  '/sounds/click_002.wav', '/sounds/pluck_001.wav', '/sounds/tick_001.wav',
  '/sounds/glass_003.wav', '/sounds/select_005.wav', '/sounds/confirmation_002.wav',
  '/sounds/error_003.wav', '/sounds/maximize_006.wav',
  '/assets/letras-180.png', '/assets/letras-192.png', '/assets/letras-512.png',
  '/assets/letras-maskable.png',
  '/assets/koko-mark.svg', '/assets/biblioteca.webp', '/assets/kiko-libro.webp',
  '/assets/kiko-win.webp', '/assets/icon-192.png', '/assets/avatars.png',
  '/assets/avatars-pop.png', '/assets/avatars-adventures.png',
  '/assets/fredoka.woff2', '/assets/dm-sans.woff2', '/socket.io/socket.io.js'
]

self.addEventListener('install', event => {
  event.waitUntil(caches.open(version).then(cache => cache.addAll(shell)))
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('kiko-letras-') && key !== version) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return

  const navigation = request.mode === 'navigate' && url.pathname === '/'
  if (!navigation && (url.search || !shell.includes(url.pathname))) return
  event.respondWith(fetch(request).catch(async () => {
    const cache = await caches.open(version)
    return cache.match(navigation ? '/' : request)
  }))
})
