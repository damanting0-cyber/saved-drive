import { mimeOf, type Drive, type DriveItem, type TransferOptions } from './drive.ts'

type Sink = (chunk: Uint8Array) => Promise<void>

interface Writable {
  write(data: Uint8Array): Promise<void>
  close(): Promise<void>
  abort(): Promise<void>
}
interface FileHandle {
  createWritable(): Promise<Writable>
}
interface Pickers {
  showSaveFilePicker?: (o: { suggestedName: string }) => Promise<FileHandle>
  showDirectoryPicker?: (o: { mode: 'readwrite' }) => Promise<{
    getFileHandle(name: string, o?: { create: boolean }): Promise<FileHandle>
  }>
}

export type Target = (item: DriveItem, drive: Drive, opts: TransferOptions) => Promise<void>

async function toDisk(handle: FileHandle, item: DriveItem, drive: Drive, opts: TransferOptions) {
  const writable = await handle.createWritable()
  try {
    await drive.download(item, (c) => writable.write(c), opts)
    await writable.close()
  } catch (e) {
    await writable.abort()
    throw e
  }
}

const safeName = (name: string) => name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^\.+/, '_') || 'file'

const fileName = (i: DriveItem) => safeName(i.kind === 'note' ? `${i.name}.txt` : i.name)

/** 아이폰·아이패드 홈 화면 앱은 파일 내려받기가 불안정해 공유 창으로 저장합니다. */
export function savesByShare(): boolean {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
  return ios && !!navigator.canShare?.({ files: [new File(['x'], 'x.txt', { type: 'text/plain' })] })
}

export const shareable = (item: DriveItem, blob: Blob) => new File([blob], fileName(item), { type: blob.type })

/** 공유 창을 엽니다. 버튼을 누른 직후에 불러야 합니다. 취소하면 false */
export async function share(files: File[]): Promise<boolean> {
  try {
    await navigator.share({ files })
    return true
  } catch (e) {
    if ((e as Error).name === 'AbortError') return false
    throw e
  }
}

export async function toBlob(item: DriveItem, drive: Drive, opts: TransferOptions): Promise<Blob> {
  const chunks: BlobPart[] = []
  const sink: Sink = async (c) => void chunks.push(c.slice() as BlobPart)
  await drive.download(item, sink, opts)
  return new Blob(chunks, { type: mimeOf(item.mime, item.name) })
}

async function toBrowserDownloads(item: DriveItem, drive: Drive, opts: TransferOptions) {
  const url = URL.createObjectURL(await toBlob(item, drive, opts))
  const a = document.createElement('a')
  a.href = url
  a.download = fileName(item)
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** 저장 위치를 고릅니다. 클릭 직후에 불러야 합니다. 사용자가 취소하면 null */
export async function chooseTarget(items: DriveItem[]): Promise<Target | null> {
  const pickers = window as unknown as Pickers
  try {
    if (items.length === 1 && pickers.showSaveFilePicker) {
      const handle = await pickers.showSaveFilePicker({ suggestedName: fileName(items[0]) })
      return (item, drive, opts) => toDisk(handle, item, drive, opts)
    }
    if (items.length > 1 && pickers.showDirectoryPicker) {
      const dir = await pickers.showDirectoryPicker({ mode: 'readwrite' })
      return async (item, drive, opts) => {
        // 같은 이름이 있으면 덮어쓰지 않고 번호를 붙입니다.
        const name = fileName(item)
        const dot = name.lastIndexOf('.')
        const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
        let free = name
        for (let n = 2; await dir.getFileHandle(free).then(() => true, () => false); n++) free = `${stem} (${n})${ext}`
        await toDisk(await dir.getFileHandle(free, { create: true }), item, drive, opts)
      }
    }
  } catch (e) {
    if ((e as Error).name === 'AbortError') return null
    throw e
  }
  return toBrowserDownloads
}
