// 빌드할 때 버전과 파일 목록이 채워집니다. 같은 도메인의 다른 앱 캐시는 건드리지 않습니다.
const PREFIX = 'saved-drive-'
const CACHE = PREFIX + '__VERSION__'
const FILES = __FILES__
// 글꼴은 버전이 바뀌어도 그대로이므로 따로 보관합니다.
const FONTS = PREFIX + 'fonts'

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE && k !== FONTS).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (e) => {
  const { request } = e
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return
  e.respondWith(
    (async () => {
      const cache = await caches.open(CACHE)
      // 화면은 새 버전을 우선하고, 연결이 없거나 느리면 저장된 버전을 씁니다.
      if (request.mode === 'navigate') {
        const slow = new Promise((_, reject) => setTimeout(reject, 3000))
        try {
          // 브라우저에 남은 옛 화면을 쓰지 않도록 서버에 다시 확인합니다.
          const response = await Promise.race([fetch(request.url, { cache: 'no-cache' }), slow])
          if (response.ok) return response
        } catch {
          // 아래에서 저장본을 씁니다.
        }
        return (await cache.match('./index.html', { ignoreVary: true })) ?? fetch(request)
      }
      const store = request.url.endsWith('.woff2') ? await caches.open(FONTS) : cache
      const hit = await store.match(request, { ignoreVary: true })
      if (hit) return hit
      const response = await fetch(request)
      // 글꼴처럼 처음 쓸 때 받는 파일도 다음을 위해 저장합니다.
      if (response.ok && request.url.includes('/assets/')) await store.put(request, response.clone())
      return response
    })(),
  )
})
