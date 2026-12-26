// 마지막으로 본 파일 목록·썸네일을 이 브라우저에 남겨, 인터넷이 없어도 볼 수 있게 합니다.
import type { Account, Drive, DriveItem } from './drive.ts'

const DB = 'saved-drive-cache'
export const OFFLINE_MESSAGE = '오프라인에서는 할 수 없습니다. 인터넷에 연결해 주세요.'

interface Snapshot {
  account: Account
  items: DriveItem[]
  savedAt: number
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function withStore<T>(name: 'snapshot' | 'thumbs', mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>) {
  const open = indexedDB.open(DB, 1)
  open.onupgradeneeded = () => {
    open.result.createObjectStore('snapshot')
    open.result.createObjectStore('thumbs')
  }
  const db = await request(open)
  try {
    return await request(run(db.transaction(name, mode).objectStore(name)))
  } finally {
    db.close()
  }
}

// 저장 공간이 없거나 사생활 보호 모드여도 앱은 그대로 동작해야 하므로 실패는 무시합니다.
const quietly = <T>(p: Promise<T>) => p.catch(() => undefined)

export const saveSnapshot = (account: Account, items: DriveItem[]) =>
  quietly(withStore('snapshot', 'readwrite', (s) => s.put({ account, items, savedAt: Date.now() }, 'latest')))

export const loadSnapshot = () =>
  quietly(withStore<Snapshot | undefined>('snapshot', 'readonly', (s) => s.get('latest')))

export const saveThumb = (id: number, blob: Blob) => quietly(withStore('thumbs', 'readwrite', (s) => s.put(blob, id)))

export async function clearOfflineData() {
  await quietly(withStore('snapshot', 'readwrite', (s) => s.clear()))
  await quietly(withStore('thumbs', 'readwrite', (s) => s.clear()))
}

/** 저장해 둔 목록만 보여주는 읽기 전용 드라이브 */
export function offlineDrive({ account, items, savedAt }: Snapshot): Drive & { offlineSince: number } {
  const refuse = async (): Promise<never> => {
    throw new Error(OFFLINE_MESSAGE)
  }
  return {
    offlineSince: savedAt,
    account,
    async list(onBatch) {
      onBatch(items)
    },
    async thumbnail(item) {
      return (await quietly(withStore<Blob | undefined>('thumbs', 'readonly', (s) => s.get(item.id)))) ?? null
    },
    upload: refuse,
    download: refuse,
    update: refuse,
    remove: refuse,
    logOut: refuse,
  }
}
