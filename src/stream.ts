/**
 * 큰 영상은 다 받지 않고 재생에 필요한 부분만 받습니다.
 * <video> 가 ./stream/번호 를 요청하면 서비스 워커가 이 화면에 묻고, 화면이 텔레그램에서 그 조각을 받아 돌려줍니다.
 */
export interface Piece {
  data: Uint8Array // start 부터 이어지는 조각
  size: number
  mime: string
}

type Read = (id: number, start: number) => Promise<Piece | null>
let read: Read | null = null

export const canStream = () => !!navigator.serviceWorker?.controller
export const streamUrl = (id: number) => `./stream/${id}`

export function serveStreams(reader: Read) {
  if (!('serviceWorker' in navigator)) return
  if (!read) {
    navigator.serviceWorker.addEventListener('message', async (e) => {
      const { type, id, start } = e.data ?? {}
      if (type !== 'stream') return
      const piece = await read!(id, start).catch(() => null)
      e.ports[0]?.postMessage(piece)
    })
    navigator.serviceWorker.startMessages()
  }
  read = reader
}
