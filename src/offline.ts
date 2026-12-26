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

type Store = 'snapshot' | 'thumbs' | 'photos'

async function withStore<T>(name: Store, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>) {
  const open = indexedDB.open(DB, 2)
  open.onupgradeneeded = () => {
    for (const store of ['snapshot', 'thumbs', 'photos'] satisfies Store[]) {
      if (!open.result.objectStoreNames.contains(store)) open.result.createObjectStore(store)
    }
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

// 열어 본 사진은 원본을 남겨 다시 볼 때 바로 띄웁니다. 오래 안 본 것부터 지웁니다.
const PHOTO_LIMIT = 300 * 1024 * 1024

interface Photo {
  blob: Blob
  usedAt: number
}

/** 전체 크기가 한도를 넘지 않도록 지울 항목 */
export function overLimit(entries: { id: IDBValidKey; size: number; usedAt: number }[], limit: number): IDBValidKey[] {
  let total = 0
  return [...entries]
    .sort((a, b) => b.usedAt - a.usedAt)
    .filter((e) => (total += e.size) > limit)
    .map((e) => e.id)
}

export async function savePhoto(id: number, blob: Blob) {
  if (blob.size > PHOTO_LIMIT) return
  await quietly(withStore('photos', 'readwrite', (s) => s.put({ blob, usedAt: Date.now() }, id)))
  const keys = await quietly(withStore('photos', 'readonly', (s) => s.getAllKeys()))
  const photos = await quietly(withStore<Photo[]>('photos', 'readonly', (s) => s.getAll()))
  if (!keys || !photos) return
  const entries = photos.map((p, i) => ({ id: keys[i], size: p.blob.size, usedAt: p.usedAt }))
  for (const old of overLimit(entries, PHOTO_LIMIT)) await removePhoto(old)
}

export async function loadPhoto(id: number): Promise<Blob | undefined> {
  const photo = await quietly(withStore<Photo | undefined>('photos', 'readonly', (s) => s.get(id)))
  if (photo) await quietly(withStore('photos', 'readwrite', (s) => s.put({ ...photo, usedAt: Date.now() }, id)))
  return photo?.blob
}

export const removePhoto = (id: IDBValidKey) => quietly(withStore('photos', 'readwrite', (s) => s.delete(id)))

export const loadThumb = (id: number) =>
  quietly(withStore<Blob | undefined>('thumbs', 'readonly', (s) => s.get(id)))

export const removeThumb = (id: number) => quietly(withStore('thumbs', 'readwrite', (s) => s.delete(id)))

export async function clearOfflineData() {
  await quietly(withStore('snapshot', 'readwrite', (s) => s.clear()))
  await quietly(withStore('thumbs', 'readwrite', (s) => s.clear()))
  await quietly(withStore('photos', 'readwrite', (s) => s.clear()))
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
      return (await loadThumb(item.id)) ?? null
    },
    head: async () => null,
    createFolder: refuse,
    upload: refuse,
    download: refuse,
    update: refuse,
    remove: refuse,
    logOut: refuse,
  }
}
