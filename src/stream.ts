/**
 * 큰 영상은 다 받지 않고 재생에 필요한 부분만 받습니다.
 * <video> 가 ./stream/번호 를 요청하면 서비스 워커가 이 화면에 묻고, 화면이 텔레그램에서 그 조각을 받아 돌려줍니다.
 * 재생이 끊기지 않게 다음 조각 몇 개를 미리 받아 둡니다.
 */
export interface Piece {
  data: Uint8Array // 그 조각 전체
  size: number
  mime: string
}

export const BLOCK = 512 * 1024
const AHEAD = 4
const KEEP = 48 // 24MB

type Read = (id: number, start: number) => Promise<Piece | null>
let read: Read | null = null
const cache = new Map<string, Promise<Piece | null>>()
/** 썸네일만 뽑는 중인 것은 미리 받지 않습니다. */
export const quiet = new Set<number>()

export const canStream = () => !!navigator.serviceWorker?.controller
export const streamUrl = (id: number) => `./stream/${id}`

function block(id: number, start: number): Promise<Piece | null> {
  const key = `${id}:${start}`
  let found = cache.get(key)
  if (found) cache.delete(key) // 방금 쓴 것은 뒤로 보냅니다.
  else {
    found = read!(id, start).catch(() => null)
    // 실패한 것은 남기지 않아 다음에 다시 받습니다.
    found.then((piece) => piece || cache.delete(key))
  }
  cache.set(key, found)
  if (cache.size > KEEP) cache.delete(cache.keys().next().value!)
  return found
}

export function serveStreams(reader: Read) {
  if (!('serviceWorker' in navigator)) return
  if (!read) {
    navigator.serviceWorker.addEventListener('message', async (e) => {
      const { type, id, start } = e.data ?? {}
      if (type !== 'stream') return
      const at = start - (start % BLOCK)
      const piece = await block(id, at)
      if (piece && !quiet.has(id)) for (let next = at + BLOCK; next <= at + AHEAD * BLOCK && next < piece.size; next += BLOCK) block(id, next)
      e.ports[0]?.postMessage(piece && { ...piece, data: piece.data.slice(start - at) })
    })
    navigator.serviceWorker.startMessages()
  }
  read = reader
  cache.clear()
}
