// The phone app's service worker. It caches the app shell so the app opens
// from the Home Screen, and never caches gateway or project API responses.
const CACHE = 'agent-center-phone-v1'
const SHELL = ['/', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png']

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)))
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/gateway/') || url.pathname.startsWith('/p/')) return
  // Network first, so a new build shows up at once; the cache covers a dropped connection.
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone()
          void caches.open(CACHE).then((cache) => cache.put(event.request, copy))
        }
        return response
      })
      .catch(() =>
        caches
          .match(event.request)
          .then((cached) => cached ?? caches.match('/'))
          .then((cached) => cached ?? Response.error()),
      ),
  )
})

// A push from Agent Center on the Mac. Every push shows a notification, which
// iOS requires; the payload names the conversation to open.
self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = {}
  }
  const url = typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/'
  event.waitUntil(
    self.registration.showNotification(data.title || 'Agent Center', {
      body: data.body || '',
      tag: data.tag || undefined,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      data: { url },
    }),
  )
})

// Opening a notification shows its conversation, in the open app when there is one.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = new URL(event.notification.data?.url || '/', self.location.origin).href
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((windows) => {
        const open = windows.find((client) => client.url.startsWith(self.location.origin))
        if (!open) return self.clients.openWindow(target)
        return open
          .focus()
          .then((client) => (client ?? open).navigate(target))
          .catch(() => self.clients.openWindow(target))
      }),
  )
})
