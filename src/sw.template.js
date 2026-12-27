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

// 영상의 한 부분을 열어 둔 화면에서 받아 옵니다. 화면만 텔레그램에 연결돼 있습니다.
async function stream(e, id) {
  const range = /bytes=(\d*)-(\d*)/.exec(e.request.headers.get('range') || '')
  const start = Number(range?.[1] || 0)
  const client = (await self.clients.get(e.clientId)) || (await self.clients.matchAll({ type: 'window' }))[0]
  if (!client) return new Response(null, { status: 503 })
  const piece = await new Promise((resolve) => {
    const channel = new MessageChannel()
    const timer = setTimeout(() => resolve(null), 60000)
    channel.port1.onmessage = (m) => (clearTimeout(timer), resolve(m.data))
    client.postMessage({ type: 'stream', id, start }, [channel.port2])
  })
  if (!piece || !piece.data.length) return new Response(null, { status: 503 })
  // 요청한 끝보다 더 보내지 않습니다. 덜 보내는 것은 괜찮고, 브라우저가 이어서 다시 묻습니다.
  const length = range?.[2] ? Math.min(piece.data.length, Number(range[2]) - start + 1) : piece.data.length
  return new Response(piece.data.subarray(0, length), {
    status: 206,
    headers: {
      'Content-Type': piece.mime,
      'Content-Length': String(length),
      'Content-Range': `bytes ${start}-${start + length - 1}/${piece.size}`,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
    },
  })
}

self.addEventListener('fetch', (e) => {
  const { request } = e
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return
  const video = /\/stream\/(\d+)$/.exec(new URL(request.url).pathname)
  if (video) return e.respondWith(stream(e, Number(video[1])))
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
