import type { Drive, DriveItem, TransferOptions } from './drive.ts'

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

export async function toBlob(item: DriveItem, drive: Drive, opts: TransferOptions): Promise<Blob> {
  const chunks: BlobPart[] = []
  const sink: Sink = async (c) => void chunks.push(c.slice() as BlobPart)
  await drive.download(item, sink, opts)
  return new Blob(chunks, { type: item.mime })
}

async function toBrowserDownloads(item: DriveItem, drive: Drive, opts: TransferOptions) {
  const url = URL.createObjectURL(await toBlob(item, drive, opts))
  const a = document.createElement('a')
  a.href = url
  a.download = safeName(item.kind === 'note' ? `${item.name}.txt` : item.name)
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** 저장 위치를 고릅니다. 클릭 직후에 불러야 합니다. 사용자가 취소하면 null */
export async function chooseTarget(items: DriveItem[]): Promise<Target | null> {
  const pickers = window as unknown as Pickers
  const fileName = (i: DriveItem) => safeName(i.kind === 'note' ? `${i.name}.txt` : i.name)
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
