// The app shell contains only public build files. API data is kept by the
// scoped application cache, never by the service worker.
const CACHE = 'agent-center-phone-__BUILD_ID__'
const SHARE_CACHE = 'agent-center-phone-shares-v1'
const PRECACHED_ASSETS = /* PRECACHE */ []
const SHELL = [
  '/',
  '/manifest.webmanifest',
  '/icon-192.png',
  '/icon-512.png',
  ...PRECACHED_ASSETS,
]
const origin = self.location.origin
const safeTarget = (value) => {
  try {
    const target = new URL(value || '/', origin)
    return target.origin === origin ? target : new URL('/', origin)
  } catch {
    return new URL('/', origin)
  }
}
const isPage = (path) =>
  path === '/' || /^\/personal\/?$/.test(path) || /^\/p\/[a-f0-9]{16}\/?$/.test(path)
const isAsset = (path) => /^\/assets\/[\w.-]+$/.test(path) || SHELL.includes(path)

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)))
  self.skipWaiting()
})

// Only the startup files are precached; pages and grammars are cached when
// they first load. Asset names carry their content hash, so the ones an older
// build cached stay valid: the newest of them move to this build's cache.
const CARRIED_ASSETS = 400

async function carryAssets(oldCaches) {
  const cache = await caches.open(CACHE)
  const kept = new Set(
    (await cache.keys()).map((request) => new URL(request.url).pathname),
  )
  const carried = []
  for (const name of oldCaches) {
    const old = await caches.open(name)
    for (const request of await old.keys()) {
      const path = new URL(request.url).pathname
      if (path.startsWith('/assets/') && !kept.has(path)) carried.push([old, request])
    }
  }
  for (const [old, request] of carried.slice(-CARRIED_ASSETS)) {
    const response = await old.match(request)
    if (response) await cache.put(request, response).catch(() => undefined)
  }
}

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then(async (keys) => {
        const old = keys.filter(
          (key) =>
            key.startsWith('agent-center-phone-') && key !== CACHE && key !== SHARE_CACHE,
        )
        await carryAssets(old).catch(() => undefined)
        await Promise.all(old.map((key) => caches.delete(key)))
      })
      .then(() => self.clients.claim()),
  )
})

async function receiveShare(request) {
  const destination = new URL('/personal/#/personal-assistant', origin)
  try {
    const data = await request.formData()
    const files = data
      .getAll('files')
      .filter((file) => file instanceof File && file.size > 0)
    const text = ['title', 'text', 'url']
      .map((key) => String(data.get(key) || ''))
      .join('\n')
    if (
      text.length > 12000 ||
      files.length > 5 ||
      files.reduce((bytes, file) => bytes + file.size, 0) > 4 * 1024 * 1024
    )
      throw new Error('too-large')
    const id = crypto.randomUUID()
    const cache = await caches.open(SHARE_CACHE)
    await cache.put(`/shared/${id}`, new Response(data))
    destination.searchParams.set('share', id)
  } catch (error) {
    destination.searchParams.set(
      'shareError',
      error.message === 'too-large' ? 'too-large' : 'unavailable',
    )
  }
  return Response.redirect(destination.href, 303)
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (url.origin !== origin) return
  if (event.request.method === 'POST' && url.pathname === '/share-target') {
    event.respondWith(receiveShare(event.request))
    return
  }
  if (event.request.method !== 'GET') return
  const navigation = event.request.mode === 'navigate' && isPage(url.pathname)
  if (!navigation && !isAsset(url.pathname)) return
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE)
      if (!navigation && url.pathname.startsWith('/assets/')) {
        const cached = await cache.match(event.request)
        if (cached) return cached
      }
      try {
        const response = await fetch(event.request)
        if (response.ok) {
          const type = response.headers.get('content-type') || ''
          if (
            (navigation && type.includes('text/html')) ||
            (!navigation && !type.includes('text/html'))
          )
            await cache
              .put(navigation ? '/' : event.request, response.clone())
              .catch(() => undefined)
        }
        return response
      } catch {
        return (await cache.match(navigation ? '/' : event.request)) || Response.error()
      }
    })(),
  )
})

// Both old and declarative push payloads work. Every push displays a
// notification, including on iOS where silent background pushes are unavailable.
self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {}
  const notification = data.notification || data
  const target = safeTarget(notification.navigate || data.url)
  const badge = data.unreadCount ?? notification.app_badge
  // Email pushes carry the email logo; anything else shows the app icon.
  // Declarative payloads send it as an absolute URL; other origins fall back.
  const iconPath =
    typeof notification.icon === 'string' ? safeTarget(notification.icon).pathname : '/'
  const icon = iconPath === '/' ? '/icon-192.png' : iconPath
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(notification.title || 'Agent Center', {
        body: notification.body || '',
        tag: notification.tag || undefined,
        icon,
        badge: '/icon-192.png',
        data: { url: target.href },
      }),
      Promise.resolve()
        .then(() => {
          if (
            badge === undefined ||
            !Number.isSafeInteger(Number(badge)) ||
            Number(badge) < 0
          )
            return
          if (Number(badge) === 0 && navigator.clearAppBadge)
            return navigator.clearAppBadge()
          return navigator.setAppBadge?.(Number(badge))
        })
        .catch(() => undefined),
    ]),
  )
})

// Navigate before focusing: iOS may ignore a navigation after focusing an
// existing window. A null navigation result also needs a new window.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = safeTarget(
    event.notification.data?.url || event.notification.navigate,
  ).href
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      })
      const open = windows.find((client) => new URL(client.url).origin === origin)
      if (open) {
        try {
          const moved = await open.navigate(target)
          if (moved) {
            moved.postMessage({ type: 'phone-open-url', url: target })
            await moved.focus()
            return
          }
        } catch {}
      }
      await self.clients.openWindow(target)
    })(),
  )
})
