import { cleanName, kindFromMime, type Drive, type DriveItem, type TransferOptions } from './drive.ts'

// 계정 연결 없이 화면을 써 볼 수 있는 가짜 드라이브. 새로고침하면 초기화됩니다.
const day = 86_400_000
const MB = 1024 * 1024

function sample(): DriveItem[] {
  const now = Date.now()
  const rows: [string, string, number, string, number][] = [
    ['제주도_협재해변.jpg', '사진/여행', 4.2 * MB, 'image/jpeg', 1],
    ['제주도_한라산.jpg', '사진/여행', 5.1 * MB, 'image/jpeg', 2],
    ['가족모임.mp4', '사진', 286 * MB, 'video/mp4', 6],
    ['2026_포트폴리오.pdf', '업무', 18 * MB, 'application/pdf', 9],
    ['회의녹음_12월.m4a', '업무', 42 * MB, 'audio/mp4', 12],
    ['계약서_초안.docx', '업무', 0.3 * MB, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 15],
    ['백업_노트북.zip', '', 1240 * MB, 'application/zip', 20],
    ['플레이리스트_드라이브.mp3', '', 9 * MB, 'audio/mpeg', 33],
  ]
  const items: DriveItem[] = rows.map(([name, folder, size, mime, age], i) => ({
    id: i + 1, name, folder, size: Math.round(size), mime, kind: kindFromMime(mime, name),
    note: '', date: now - age * day, forwarded: false, editable: true,
  }))
  items.push({
    id: 100, kind: 'note', name: '장보기 목록', folder: '', note: '장보기 목록\n우유, 계란, 원두',
    size: 40, mime: 'text/plain', date: now - day / 2, forwarded: false, editable: true,
  })
  return items
}

export function createDemoDrive(): Drive {
  const files = new Map<number, File>()
  let nextId = 1000
  return {
    account: { name: '체험 계정', premium: false },
    async list(onBatch, _signal, newerThan = 0) {
      if (!newerThan) onBatch(sample())
    },
    async thumbnail(item) {
      const file = files.get(item.id)
      return file && item.kind === 'image' ? file : null
    },
    async head(item, bytes) {
      return files.get(item.id)?.slice(0, bytes, item.mime) ?? null
    },
    async createFolder(path) {
      return {
        id: nextId++, kind: 'note', name: path, folder: path, note: '', size: 0, date: Date.now(),
        mime: 'text/plain', forwarded: false, editable: true, marker: true,
      }
    },
    async upload(file, folder, { onProgress, onPreview, signal }: TransferOptions) {
      // 체험에서도 미리보기 게이지가 어떻게 보이는지 보여줍니다.
      if (/^(image|video)\//.test(file.type)) onPreview?.(1, 1)
      for (let step = 1; step <= 5; step++) {
        await new Promise((r) => setTimeout(r, 60))
        signal.throwIfAborted()
        onProgress((file.size * step) / 5, file.size)
      }
      const id = nextId++
      files.set(id, file)
      return {
        id, name: file.name, folder, note: '', size: file.size, date: Date.now(),
        mime: file.type, kind: kindFromMime(file.type, file.name), forwarded: false, editable: true,
      }
    },
    async download(item, sink, { onProgress }) {
      const file = files.get(item.id)
      const bytes = file
        ? new Uint8Array(await file.arrayBuffer())
        : new TextEncoder().encode(item.note || `체험용 파일입니다: ${item.name}`)
      await sink(bytes)
      onProgress(bytes.length, bytes.length)
    },
    async update(item, changes) {
      return {
        ...item,
        folder: changes.folder ?? item.folder,
        trashed: changes.trashed ?? item.trashed,
        name: changes.name === undefined ? item.name : cleanName(changes.name) || item.name,
      }
    },
    async remove() {},
    async logOut() {},
  }
}
